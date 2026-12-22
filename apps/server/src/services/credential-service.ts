import type { OAuthPurpose } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { ImapConnectionOptions, MailAuthentication, MailConnectionOptions } from '../mail/mail-connection.ts';
import type { OAuthApplication, OAuthClient } from '../mail/oauth/oauth-client.ts';
import type { AccountCredential, AccountRecord, GmailSendGrant, OAuthTokenSet } from '../models/account-record.ts';
import type { CredentialVault, SealedSecret } from '../security/credential-vault.ts';
import { AppError } from '../utils/app-error.ts';
import { KeyedMutex } from '../utils/async-control.ts';
import type { PreferenceService } from './preference-service.ts';

interface CredentialServiceDependencies {
  accounts: AccountRepository;
  vault: CredentialVault;
  oauthClient: OAuthClient;
  preferences: PreferenceService;
}

/** 某个用途已有的授权，以及续期时要用的应用 */
interface TokenHolder {
  application: OAuthApplication;
  tokens: OAuthTokenSet;
}

/** 唯一能接触明文凭据的服务：解密、续期令牌，并组装成可直接使用的连接参数 */
export class CredentialService {
  readonly #accounts: AccountRepository;
  readonly #vault: CredentialVault;
  readonly #oauthClient: OAuthClient;
  readonly #preferences: PreferenceService;
  /** 同一账户的多个连接同时发现令牌过期时，只刷新一次 */
  readonly #refreshMutex = new KeyedMutex<string>();

  constructor(dependencies: CredentialServiceDependencies) {
    this.#accounts = dependencies.accounts;
    this.#vault = dependencies.vault;
    this.#oauthClient = dependencies.oauthClient;
    this.#preferences = dependencies.preferences;
  }

  seal(accountId: string, credential: AccountCredential): SealedSecret {
    return this.#vault.seal(accountId, credential);
  }

  resolveProxyUrl(useProxy: boolean): string | null {
    return (useProxy && this.#preferences.current.proxyUrl) || null;
  }

  async resolveImapConnection(account: AccountRecord): Promise<ImapConnectionOptions> {
    return {
      endpoint: account.imap,
      username: account.imapUsername,
      authentication: await this.#resolveAuthentication(account),
      proxyUrl: this.resolveProxyUrl(account.useProxy),
      traits: getProvider(account.providerId).traits,
    };
  }

  async resolveSmtpConnection(account: AccountRecord): Promise<MailConnectionOptions> {
    return {
      endpoint: account.smtp,
      username: account.smtpUsername,
      authentication: await this.#resolveAuthentication(account),
      proxyUrl: this.resolveProxyUrl(account.useProxy),
    };
  }

  /** 走 HTTPS 接口发信所需的访问令牌 */
  async resolveWebSendToken(account: AccountRecord, purpose: Exclude<OAuthPurpose, 'mail'>): Promise<string> {
    return (await this.#ensureFreshTokens(account, purpose)).accessToken;
  }

  /** 只换授权码，已有的发信授权继续有效 */
  savePassword(accountId: string, password: string): void {
    const credential = this.#load(accountId);
    this.#save(accountId, { ...(credential.kind === 'password' ? credential : {}), kind: 'password', password });
  }

  /** 收信与 Graph 发信的令牌各自独立续期，更新其中一个时不能覆盖另一个 */
  storeMicrosoftTokens(accountId: string, purpose: 'mail' | 'graph-send', tokens: OAuthTokenSet): void {
    const credential = this.#load(accountId);
    if (credential.kind !== 'oauth2') {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { message: '这个账户不是通过 Microsoft 登录接入的' });
    }
    this.#save(accountId, purpose === 'mail' ? { ...credential, mail: tokens } : { ...credential, graphSend: tokens });
  }

  storeGmailGrant(accountId: string, grant: GmailSendGrant): void {
    const credential = this.#load(accountId);
    if (credential.kind !== 'password') {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { message: '这个账户不能使用 Gmail 接口发信' });
    }
    this.#save(accountId, { ...credential, gmailSend: grant });
  }

  findGmailGrant(accountId: string): GmailSendGrant | null {
    const credential = this.#load(accountId);
    return (credential.kind === 'password' && credential.gmailSend) || null;
  }

  isAuthorized(accountId: string, purpose: OAuthPurpose): boolean {
    return this.#findTokenHolder(accountId, purpose) !== null;
  }

  #save(accountId: string, credential: AccountCredential): void {
    this.#accounts.saveCredential(accountId, this.#vault.seal(accountId, credential));
  }

  #load(accountId: string): AccountCredential {
    const sealed = this.#accounts.findCredential(accountId);
    if (!sealed) {
      throw new AppError('MAIL_AUTH_FAILED', { message: '没有找到已保存的授权码，请重新填写' });
    }
    const credential = this.#vault.open<AccountCredential>(accountId, sealed);
    if (!credential) {
      throw new AppError('MAIL_AUTH_FAILED', { message: '本机无法解开已保存的授权码，请重新填写一次' });
    }
    return credential;
  }

  async #resolveAuthentication(account: AccountRecord): Promise<MailAuthentication> {
    const credential = this.#load(account.id);
    if (credential.kind === 'password') {
      return { kind: 'password', password: credential.password };
    }
    const { accessToken, expiresAt } = await this.#ensureFreshTokens(account, 'mail');
    return { kind: 'oauth2', accessToken, expiresAt };
  }

  #findTokenHolder(accountId: string, purpose: OAuthPurpose): TokenHolder | null {
    const credential = this.#load(accountId);
    if (purpose === 'gmail-send') {
      return (credential.kind === 'password' && credential.gmailSend) || null;
    }
    const tokens = credential.kind === 'oauth2' ? (purpose === 'mail' ? credential.mail : credential.graphSend) : null;
    return tokens && { application: { clientId: this.#preferences.current.microsoftClientId, clientSecret: null }, tokens };
  }

  #ensureFreshTokens(account: AccountRecord, purpose: OAuthPurpose): Promise<OAuthTokenSet> {
    return this.#refreshMutex.runExclusive(`${account.id}:${purpose}`, async () => {
      // 进入临界区后重新读取，前一个等待者可能刚刚完成续期
      const holder = this.#findTokenHolder(account.id, purpose);
      if (!holder) {
        throw new AppError('OAUTH_GRANT_EXPIRED');
      }
      const { application, tokens } = holder;
      if (tokens.expiresAt - Date.now() > MAIL_POLICY.oauth.refreshLeadMs) {
        return tokens;
      }
      if (!application.clientId) {
        throw new AppError('OAUTH_CLIENT_MISSING', { message: '还没有配置 Microsoft 应用 ID' });
      }
      const refreshedTokens = await this.#oauthClient.refresh({
        application,
        purpose,
        refreshToken: tokens.refreshToken,
        proxyUrl: this.resolveProxyUrl(account.useProxy),
      });
      this.#storeRefreshedTokens(account.id, purpose, refreshedTokens);
      return refreshedTokens;
    });
  }

  #storeRefreshedTokens(accountId: string, purpose: OAuthPurpose, tokens: OAuthTokenSet): void {
    if (purpose !== 'gmail-send') {
      this.storeMicrosoftTokens(accountId, purpose, tokens);
      return;
    }
    const grant = this.findGmailGrant(accountId);
    if (grant) {
      this.storeGmailGrant(accountId, { ...grant, tokens });
    }
  }
}

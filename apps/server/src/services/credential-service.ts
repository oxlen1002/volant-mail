import type { OAuthPurpose } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { ImapConnectionOptions, MailAuthentication, MailConnectionOptions } from '../mail/mail-connection.ts';
import type { MicrosoftOAuthClient } from '../mail/oauth/microsoft-oauth-client.ts';
import type { AccountCredential, AccountRecord, OAuthTokenSet } from '../models/account-record.ts';
import type { CredentialVault, SealedSecret } from '../security/credential-vault.ts';
import { AppError } from '../utils/app-error.ts';
import { KeyedMutex } from '../utils/async-control.ts';
import type { PreferenceService } from './preference-service.ts';

interface CredentialServiceDependencies {
  accounts: AccountRepository;
  vault: CredentialVault;
  oauthClient: MicrosoftOAuthClient;
  preferences: PreferenceService;
}

/** 唯一能接触明文凭据的服务：解密、续期令牌，并组装成可直接使用的连接参数 */
export class CredentialService {
  readonly #accounts: AccountRepository;
  readonly #vault: CredentialVault;
  readonly #oauthClient: MicrosoftOAuthClient;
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

  save(accountId: string, credential: AccountCredential): void {
    this.#accounts.saveCredential(accountId, this.#vault.seal(accountId, credential));
  }

  load(accountId: string): AccountCredential {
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

  resolveProxyUrl(useProxy: boolean): string | null {
    return (useProxy && this.#preferences.current.proxyUrl) || null;
  }

  async resolveImapConnection(account: AccountRecord): Promise<ImapConnectionOptions> {
    return {
      endpoint: account.imap,
      username: account.imapUsername,
      authentication: await this.#resolveAuthentication(account.id),
      proxyUrl: this.resolveProxyUrl(account.useProxy),
      traits: getProvider(account.providerId).traits,
    };
  }

  async resolveSmtpConnection(account: AccountRecord): Promise<MailConnectionOptions> {
    return {
      endpoint: account.smtp,
      username: account.smtpUsername,
      authentication: await this.#resolveAuthentication(account.id),
      proxyUrl: this.resolveProxyUrl(account.useProxy),
    };
  }

  async resolveGraphAccessToken(accountId: string): Promise<string> {
    return (await this.#ensureFreshTokens(accountId, 'graph-send')).accessToken;
  }

  async #resolveAuthentication(accountId: string): Promise<MailAuthentication> {
    const credential = this.load(accountId);
    if (credential.kind === 'password') {
      return { kind: 'password', password: credential.password };
    }
    const { accessToken, expiresAt } = await this.#ensureFreshTokens(accountId, 'mail');
    return { kind: 'oauth2', accessToken, expiresAt };
  }

  #ensureFreshTokens(accountId: string, purpose: OAuthPurpose): Promise<OAuthTokenSet> {
    return this.#refreshMutex.runExclusive(`${accountId}:${purpose}`, async () => {
      // 进入临界区后重新读取，前一个等待者可能刚刚完成续期
      const credential = this.load(accountId);
      const tokens = credential.kind === 'oauth2' ? (purpose === 'mail' ? credential.mail : credential.graphSend) : null;
      if (!tokens) {
        throw new AppError('OAUTH_GRANT_EXPIRED');
      }
      if (tokens.expiresAt - Date.now() > MAIL_POLICY.oauth.refreshLeadMs) {
        return tokens;
      }
      const { microsoftClientId } = this.#preferences.current;
      if (!microsoftClientId) {
        throw new AppError('OAUTH_CLIENT_MISSING');
      }
      const refreshedTokens = await this.#oauthClient.refresh(microsoftClientId, purpose, tokens.refreshToken);
      this.storeTokens(accountId, purpose, refreshedTokens);
      return refreshedTokens;
    });
  }

  /** 收信与 Graph 发信的令牌各自独立续期，更新其中一个时不能覆盖另一个 */
  storeTokens(accountId: string, purpose: OAuthPurpose, tokens: OAuthTokenSet): void {
    const credential = this.load(accountId);
    if (credential.kind !== 'oauth2') {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { message: '这个账户不是通过 Microsoft 登录接入的' });
    }
    this.save(accountId, purpose === 'mail' ? { ...credential, mail: tokens } : { ...credential, graphSend: tokens });
  }
}

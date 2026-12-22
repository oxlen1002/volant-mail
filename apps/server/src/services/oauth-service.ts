import { randomUUID } from 'node:crypto';
import type { GoogleApplication, OAuthPurpose, OAuthStartDto, StartGoogleOAuthBody, StartMicrosoftOAuthBody } from '@volant/shared/contracts';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { mapMailError } from '../mail/mail-error-mapper.ts';
import type { AuthorizationResult, OAuthApplication, OAuthClient } from '../mail/oauth/oauth-client.ts';
import type { OAuthIssuer } from '../mail/oauth/oauth-permissions.ts';
import type { AccountRecord } from '../models/account-record.ts';
import { AppError } from '../utils/app-error.ts';
import type { Logger } from '../utils/logger.ts';
import { isSameMailbox } from '../utils/mailbox-identity.ts';
import type { CredentialService } from './credential-service.ts';
import type { OutgoingChannelService } from './outgoing-channel-service.ts';
import type { PreferenceService } from './preference-service.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

/** 授权完成后要做的事因用途而异 */
type AuthorizationTarget =
  /** 尚未接入的新账户，令牌先放在内存里等待接入 */
  | { purpose: 'mail'; accountId: string | null; application: OAuthApplication }
  | { purpose: 'graph-send'; accountId: string; application: OAuthApplication }
  | { purpose: 'gmail-send'; accountId: string; application: GoogleApplication };

interface AuthorizationFlow {
  flowId: string;
  target: AuthorizationTarget;
  codeVerifier: string;
  proxyUrl: string | null;
  expiresAt: number;
}

interface AuthorizationGrant extends AuthorizationResult {
  expiresAt: number;
}

export interface OAuthCallbackQuery {
  state?: string | undefined;
  code?: string | undefined;
  error?: string | undefined;
  error_description?: string | undefined;
}

/** 供回调页面展示 */
export interface OAuthCallbackOutcome {
  /** 回跳地址无效时无从得知是哪一家 */
  issuerName: OAuthIssuer['name'] | null;
  failure: AppError | null;
}

interface OAuthServiceDependencies {
  accounts: AccountRepository;
  oauthClient: OAuthClient;
  credentialService: CredentialService;
  channelService: OutgoingChannelService;
  preferences: PreferenceService;
  coordinator: SyncCoordinator;
  events: EventBus;
  logger: Logger;
  /** 端口在服务启动后才确定，因此延迟读取 */
  getRedirectUri: (host: OAuthIssuer['redirectHost']) => string;
}

function removeExpired<TEntry extends { expiresAt: number }>(entries: Map<string, TEntry>): void {
  for (const [key, entry] of entries) {
    if (entry.expiresAt < Date.now()) {
      entries.delete(key);
    }
  }
}

/**
 * Microsoft 与 Google 的授权流程。授权在系统浏览器里完成，令牌只在本机内存与加密存储之间流转，
 * 界面拿到的只是一次性的 grantId。
 */
export class OAuthService {
  readonly #dependencies: OAuthServiceDependencies;
  /** 以 state 为键，回调时一次性取走，防止重放与跨站伪造 */
  readonly #flows = new Map<string, AuthorizationFlow>();
  readonly #grants = new Map<string, AuthorizationGrant>();

  constructor(dependencies: OAuthServiceDependencies) {
    this.#dependencies = dependencies;
  }

  startMicrosoft({ purpose, emailHint, accountId }: StartMicrosoftOAuthBody): OAuthStartDto {
    const clientId = this.#dependencies.preferences.current.microsoftClientId;
    if (!clientId) {
      throw new AppError('OAUTH_CLIENT_MISSING', { message: '还没有配置 Microsoft 应用 ID' });
    }
    const application: OAuthApplication = { clientId, clientSecret: null };
    const account = accountId === null ? null : this.#requireAccount(accountId);
    if (purpose === 'mail') {
      return this.#start({ purpose, accountId, application }, account, emailHint);
    }
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    return this.#start({ purpose, accountId: account.id, application }, account, emailHint);
  }

  startGoogle({ accountId, application }: StartGoogleOAuthBody): OAuthStartDto {
    const account = this.#requireAccount(accountId);
    const knownApplication = application ?? this.#dependencies.credentialService.findGmailGrant(accountId)?.application;
    if (!knownApplication) {
      throw new AppError('OAUTH_CLIENT_MISSING', { message: '还没有填写 Google 客户端 ID' });
    }
    return this.#start({ purpose: 'gmail-send', accountId, application: knownApplication }, account, account.email);
  }

  /** 处理浏览器回跳。无论成败都会通知界面，返回结果供回调页面展示 */
  async handleCallback(query: OAuthCallbackQuery): Promise<OAuthCallbackOutcome> {
    removeExpired(this.#flows);
    const flow = query.state ? this.#flows.get(query.state) : undefined;
    if (!query.state || !flow) {
      return { issuerName: null, failure: new AppError('OAUTH_GRANT_EXPIRED') };
    }
    this.#flows.delete(query.state);
    const issuerName = this.#dependencies.oauthClient.getIssuer(flow.target.purpose).name;
    try {
      const result = await this.#exchange(flow, issuerName, query);
      const grantId = await this.#applyResult(flow.target, issuerName, result);
      this.#publishCompletion(flow, { grantId, email: result.email, failure: null });
      return { issuerName, failure: null };
    } catch (error) {
      const failure = mapMailError(error);
      this.#dependencies.logger.warn({ issuerName, code: failure.code, detail: failure.detail }, '授权没有完成');
      this.#publishCompletion(flow, { grantId: null, email: null, failure });
      return { issuerName, failure };
    }
  }

  /** 只读取不作废：后续验证失败时用户可以直接重试，不必重新登录 */
  peekGrant(grantId: string): AuthorizationResult {
    removeExpired(this.#grants);
    const grant = this.#grants.get(grantId);
    if (!grant) {
      throw new AppError('OAUTH_GRANT_EXPIRED');
    }
    return grant;
  }

  discardGrant(grantId: string): void {
    this.#grants.delete(grantId);
  }

  #start(target: AuthorizationTarget, account: AccountRecord | null, emailHint: string): OAuthStartDto {
    const { oauthClient, credentialService } = this.#dependencies;
    removeExpired(this.#flows);
    const { authorizationUrl, state, codeVerifier } = oauthClient.createAuthorizationRequest({
      application: target.application,
      purpose: target.purpose,
      redirectUri: this.#resolveRedirectUri(target.purpose),
      emailHint: account?.email ?? emailHint,
    });
    const flowId = randomUUID();
    this.#flows.set(state, {
      flowId,
      target,
      codeVerifier,
      proxyUrl: credentialService.resolveProxyUrl(account?.useProxy ?? false),
      expiresAt: Date.now() + MAIL_POLICY.oauth.flowLifetimeMs,
    });
    return { flowId, authorizationUrl };
  }

  #resolveRedirectUri(purpose: OAuthPurpose): string {
    const { oauthClient, getRedirectUri } = this.#dependencies;
    return getRedirectUri(oauthClient.getIssuer(purpose).redirectHost);
  }

  #exchange({ target, codeVerifier, proxyUrl }: AuthorizationFlow, issuerName: string, query: OAuthCallbackQuery): Promise<AuthorizationResult> {
    if (!query.code) {
      const detail = [query.error, query.error_description?.split('\n')[0]].filter(Boolean).join(' · ');
      const isDeclined = query.error === 'access_denied';
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { detail, ...(isDeclined ? { message: `你取消了 ${issuerName} 授权` } : {}) });
    }
    return this.#dependencies.oauthClient.exchangeCode({
      application: target.application,
      purpose: target.purpose,
      redirectUri: this.#resolveRedirectUri(target.purpose),
      code: query.code,
      codeVerifier,
      proxyUrl,
    });
  }

  /** 新账户返回 grantId 等待接入；已有账户直接更新凭据 */
  async #applyResult(target: AuthorizationTarget, issuerName: string, result: AuthorizationResult): Promise<string | null> {
    const { credentialService, channelService, coordinator } = this.#dependencies;
    if (target.accountId === null) {
      if (!result.email) {
        throw new AppError('OAUTH_AUTHORIZATION_FAILED', { detail: `${issuerName} 没有返回邮箱地址` });
      }
      const grantId = randomUUID();
      this.#grants.set(grantId, { ...result, expiresAt: Date.now() + MAIL_POLICY.oauth.flowLifetimeMs });
      return grantId;
    }
    const account = this.#requireAccount(target.accountId);
    // 浏览器里登录的可能是另一个账户，绑错会导致收发串号
    if (result.email && !isSameMailbox(result.email, account.email)) {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', {
        message: `登录的是 ${result.email}，与当前账户 ${account.email} 不一致`,
      });
    }
    switch (target.purpose) {
      case 'mail':
        credentialService.storeMicrosoftTokens(account.id, 'mail', result.tokens);
        await coordinator.restart(account.id);
        break;
      case 'graph-send':
        credentialService.storeMicrosoftTokens(account.id, 'graph-send', result.tokens);
        await channelService.select(account.id, 'graph');
        break;
      case 'gmail-send':
        // 先存下授权：即使随后发现没有启用 Gmail API，用户启用之后也不必再授权一次
        credentialService.storeGmailGrant(account.id, { application: target.application, tokens: result.tokens });
        await channelService.select(account.id, 'gmail-api');
        break;
    }
    return null;
  }

  #requireAccount(accountId: string): AccountRecord {
    const account = this.#dependencies.accounts.findById(accountId);
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    return account;
  }

  #publishCompletion(
    { flowId, target }: AuthorizationFlow,
    outcome: { grantId: string | null; email: string | null; failure: AppError | null },
  ): void {
    this.#dependencies.events.publish({
      type: 'oauth.completed',
      flowId,
      purpose: target.purpose,
      accountId: target.accountId,
      grantId: outcome.grantId,
      email: outcome.email,
      failure: outcome.failure?.toFailure() ?? null,
    });
  }
}

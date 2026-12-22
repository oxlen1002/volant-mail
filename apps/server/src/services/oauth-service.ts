import { randomUUID } from 'node:crypto';
import type { OAuthPurpose, OAuthStartDto, StartOAuthBody } from '@volant/shared/contracts';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { mapMailError } from '../mail/mail-error-mapper.ts';
import type { AuthorizationResult, MicrosoftOAuthClient } from '../mail/oauth/microsoft-oauth-client.ts';
import { AppError } from '../utils/app-error.ts';
import type { Logger } from '../utils/logger.ts';
import type { AccountStatusService } from './account-status-service.ts';
import type { CredentialService } from './credential-service.ts';
import type { PreferenceService } from './preference-service.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

interface AuthorizationFlow {
  flowId: string;
  purpose: OAuthPurpose;
  accountId: string | null;
  clientId: string;
  codeVerifier: string;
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

interface OAuthServiceDependencies {
  accounts: AccountRepository;
  oauthClient: MicrosoftOAuthClient;
  credentialService: CredentialService;
  statusService: AccountStatusService;
  preferences: PreferenceService;
  coordinator: SyncCoordinator;
  events: EventBus;
  logger: Logger;
  /** 端口在服务启动后才确定，因此延迟读取 */
  getRedirectUri: () => string;
}

function removeExpired<TEntry extends { expiresAt: number }>(entries: Map<string, TEntry>): void {
  for (const [key, entry] of entries) {
    if (entry.expiresAt < Date.now()) {
      entries.delete(key);
    }
  }
}

/**
 * Microsoft 登录流程。授权在系统浏览器里完成，令牌只在本机内存与加密存储之间流转，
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

  start({ purpose, emailHint, accountId }: StartOAuthBody): OAuthStartDto {
    const { oauthClient, preferences, accounts, getRedirectUri } = this.#dependencies;
    const clientId = preferences.current.microsoftClientId;
    if (!clientId) {
      throw new AppError('OAUTH_CLIENT_MISSING');
    }
    const account = accountId === null ? null : accounts.findById(accountId);
    if ((accountId !== null || purpose === 'graph-send') && !account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    removeExpired(this.#flows);
    const { authorizationUrl, state, codeVerifier } = oauthClient.createAuthorizationRequest({
      clientId,
      purpose,
      redirectUri: getRedirectUri(),
      emailHint: account?.email ?? emailHint,
    });
    const flowId = randomUUID();
    this.#flows.set(state, {
      flowId,
      purpose,
      accountId,
      clientId,
      codeVerifier,
      expiresAt: Date.now() + MAIL_POLICY.oauth.flowLifetimeMs,
    });
    return { flowId, authorizationUrl };
  }

  /** 处理浏览器回跳。无论成败都会通知界面，返回失败原因供回调页面展示 */
  async handleCallback(query: OAuthCallbackQuery): Promise<AppError | null> {
    removeExpired(this.#flows);
    const flow = query.state ? this.#flows.get(query.state) : undefined;
    if (!query.state || !flow) {
      return new AppError('OAUTH_GRANT_EXPIRED');
    }
    this.#flows.delete(query.state);
    try {
      const result = await this.#exchange(flow, query);
      const grantId = await this.#applyResult(flow, result);
      this.#publishCompletion(flow, { grantId, email: result.email, failure: null });
      return null;
    } catch (error) {
      const failure = mapMailError(error);
      this.#dependencies.logger.warn({ code: failure.code, detail: failure.detail }, 'Microsoft 授权失败');
      this.#publishCompletion(flow, { grantId: null, email: null, failure });
      return failure;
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

  #exchange(flow: AuthorizationFlow, query: OAuthCallbackQuery): Promise<AuthorizationResult> {
    if (!query.code) {
      const detail = [query.error, query.error_description?.split('\n')[0]].filter(Boolean).join(' · ');
      const isDeclined = query.error === 'access_denied';
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { detail, ...(isDeclined ? { message: '你取消了 Microsoft 授权' } : {}) });
    }
    return this.#dependencies.oauthClient.exchangeCode({
      clientId: flow.clientId,
      purpose: flow.purpose,
      redirectUri: this.#dependencies.getRedirectUri(),
      code: query.code,
      codeVerifier: flow.codeVerifier,
    });
  }

  /** 新账户返回 grantId 等待接入；已有账户直接更新凭据 */
  async #applyResult(flow: AuthorizationFlow, result: AuthorizationResult): Promise<string | null> {
    const { accounts, credentialService, statusService, coordinator } = this.#dependencies;
    if (flow.accountId === null) {
      if (!result.email) {
        throw new AppError('OAUTH_AUTHORIZATION_FAILED', { detail: 'Microsoft 没有返回邮箱地址' });
      }
      const grantId = randomUUID();
      this.#grants.set(grantId, { ...result, expiresAt: Date.now() + MAIL_POLICY.oauth.flowLifetimeMs });
      return grantId;
    }
    const account = accounts.findById(flow.accountId);
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    // 浏览器里登录的可能是另一个微软账户，绑错会导致收发串号
    if (result.email && result.email.toLowerCase() !== account.email.toLowerCase()) {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', {
        message: `登录的是 ${result.email}，与当前账户 ${account.email} 不一致`,
      });
    }
    credentialService.storeTokens(account.id, flow.purpose, result.tokens);
    if (flow.purpose === 'graph-send') {
      accounts.updateOutgoingChannel(account.id, 'graph');
      statusService.publish(account.id);
    } else {
      await coordinator.restart(account.id);
    }
    return null;
  }

  #publishCompletion(
    flow: AuthorizationFlow,
    outcome: { grantId: string | null; email: string | null; failure: AppError | null },
  ): void {
    this.#dependencies.events.publish({
      type: 'oauth.completed',
      flowId: flow.flowId,
      purpose: flow.purpose,
      accountId: flow.accountId,
      grantId: outcome.grantId,
      email: outcome.email,
      failure: outcome.failure?.toFailure() ?? null,
    });
  }
}

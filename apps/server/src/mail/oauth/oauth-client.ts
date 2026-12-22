import { createHash, randomBytes } from 'node:crypto';
import type { OAuthPurpose } from '@volant/shared/contracts';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import type { OAuthTokenSet } from '../../models/account-record.ts';
import { createServiceFetch } from '../../network/service-fetch.ts';
import { AppError } from '../../utils/app-error.ts';
import type { OAuthIssuer, OAuthPermission } from './oauth-permissions.ts';

/** 用户在微软或 Google 登记的应用。微软的公共客户端没有密钥 */
export interface OAuthApplication {
  clientId: string;
  clientSecret: string | null;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface AuthorizationRequest {
  authorizationUrl: string;
  state: string;
  codeVerifier: string;
}

export interface AuthorizationResult {
  tokens: OAuthTokenSet;
  /** 对方确认的登录邮箱；XOAUTH2 必须使用它而不是用户手填的别名 */
  email: string | null;
}

/** 令牌由对方通过 TLS 直接返回给本机，仅读取其中的邮箱用于展示与登录，无需再验签 */
function readEmailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split('.')[1];
  if (!payload) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    const candidates = [claims.email, claims.preferred_username];
    return candidates.find((value): value is string => typeof value === 'string' && value.includes('@')) ?? null;
  } catch {
    return null;
  }
}

function toTokenSet(response: TokenResponse, previousRefreshToken: string): OAuthTokenSet {
  return {
    accessToken: response.access_token ?? '',
    // 微软不保证每次都换发新的刷新令牌，Google 续期时从不返回
    refreshToken: response.refresh_token ?? previousRefreshToken,
    expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000,
  };
}

function describeTokenFailure(issuer: OAuthIssuer, status: number, body: TokenResponse): AppError {
  const detail = [body.error, body.error_description?.split('\n')[0]].filter(Boolean).join(' · ') || `HTTP ${status}`;
  switch (body.error) {
    // 用户改了密码、撤销授权或长期未使用时，刷新令牌会失效，只能重新登录
    case 'invalid_grant':
    case 'interaction_required':
      return new AppError('OAUTH_GRANT_EXPIRED', { message: `${issuer.name} 授权已过期，请重新授权`, detail });
    case 'invalid_client':
    case 'unauthorized_client':
      return new AppError('OAUTH_AUTHORIZATION_FAILED', { message: `${issuer.name} 不认识这个应用，请检查填写的应用 ID 与密钥`, detail });
    default:
      return new AppError('OAUTH_AUTHORIZATION_FAILED', { message: `${issuer.name} 授权没有完成`, detail });
  }
}

/** 授权码 + PKCE。桌面应用保管不住密钥，安全性由一次性的校验码保证 */
export class OAuthClient {
  readonly #permissions: Record<OAuthPurpose, OAuthPermission>;

  constructor(permissions: Record<OAuthPurpose, OAuthPermission>) {
    this.#permissions = permissions;
  }

  getIssuer(purpose: OAuthPurpose): OAuthIssuer {
    return this.#permissions[purpose].issuer;
  }

  createAuthorizationRequest(options: {
    application: OAuthApplication;
    purpose: OAuthPurpose;
    redirectUri: string;
    emailHint: string;
  }): AuthorizationRequest {
    const { issuer, scope } = this.#permissions[options.purpose];
    const state = randomBytes(24).toString('base64url');
    const codeVerifier = randomBytes(48).toString('base64url');
    const authorizationUrl = new URL(issuer.authorizeUrl);
    authorizationUrl.search = new URLSearchParams({
      client_id: options.application.clientId,
      response_type: 'code',
      redirect_uri: options.redirectUri,
      scope,
      state,
      code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...issuer.authorizationParameters,
      ...(options.emailHint ? { login_hint: options.emailHint } : {}),
    }).toString();
    return { authorizationUrl: authorizationUrl.toString(), state, codeVerifier };
  }

  async exchangeCode(options: {
    application: OAuthApplication;
    purpose: OAuthPurpose;
    redirectUri: string;
    code: string;
    codeVerifier: string;
    proxyUrl: string | null;
  }): Promise<AuthorizationResult> {
    const { issuer, revocableScope } = this.#permissions[options.purpose];
    const response = await this.#requestToken(options, {
      grant_type: 'authorization_code',
      code: options.code,
      redirect_uri: options.redirectUri,
      code_verifier: options.codeVerifier,
    });
    if (revocableScope && !response.scope?.split(' ').includes(revocableScope)) {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { message: `没有得到发信权限。请重新授权，并在 ${issuer.name} 的同意页上勾选发送邮件` });
    }
    return { tokens: toTokenSet(response, ''), email: readEmailFromIdToken(response.id_token) };
  }

  async refresh(options: {
    application: OAuthApplication;
    purpose: OAuthPurpose;
    refreshToken: string;
    proxyUrl: string | null;
  }): Promise<OAuthTokenSet> {
    const response = await this.#requestToken(options, { grant_type: 'refresh_token', refresh_token: options.refreshToken });
    return toTokenSet(response, options.refreshToken);
  }

  async #requestToken(
    { application, purpose, proxyUrl }: { application: OAuthApplication; purpose: OAuthPurpose; proxyUrl: string | null },
    grant: Record<string, string>,
  ): Promise<TokenResponse> {
    const { issuer, scope } = this.#permissions[purpose];
    const { connectTimeoutMs, requestTimeoutMs } = MAIL_POLICY.oauth;
    let response: Response;
    try {
      response = await createServiceFetch({ proxyUrl, connectTimeoutMs })(issuer.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: application.clientId,
          ...(application.clientSecret ? { client_secret: application.clientSecret } : {}),
          ...(issuer.isScopeRequiredForToken ? { scope } : {}),
          ...grant,
        }).toString(),
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      throw new AppError('MAIL_NETWORK_UNREACHABLE', { message: `连接不上 ${issuer.name} 登录服务`, cause: error });
    }
    const body = (await response.json().catch(() => ({}))) as TokenResponse;
    if (response.ok && body.access_token) {
      return body;
    }
    throw describeTokenFailure(issuer, response.status, body);
  }
}

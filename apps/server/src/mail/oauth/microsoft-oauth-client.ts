import { createHash, randomBytes } from 'node:crypto';
import type { OAuthPurpose } from '@volant/shared/contracts';
import type { MicrosoftEndpoints } from '../../config/app-config.ts';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import type { OAuthTokenSet } from '../../models/account-record.ts';
import { AppError } from '../../utils/app-error.ts';

/** 收发信与 Graph 属于不同的资源，微软不允许在同一次授权里混合申请 */
const IDENTITY_SCOPES = 'openid email profile offline_access';
const SCOPES: Record<OAuthPurpose, string> = {
  mail: `https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send ${IDENTITY_SCOPES}`,
  'graph-send': `https://graph.microsoft.com/Mail.Send ${IDENTITY_SCOPES}`,
};

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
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
  /** 微软确认的登录邮箱；XOAUTH2 必须使用它而不是用户手填的别名 */
  email: string | null;
}

interface AuthorizationOptions {
  clientId: string;
  redirectUri: string;
  purpose: OAuthPurpose;
  emailHint: string;
}

/** 令牌由微软通过 TLS 直接返回给本机，仅读取其中的邮箱用于展示与登录，无需再验签 */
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

/** 公共客户端 + 授权码 + PKCE：桌面应用无法保管密钥，因此不使用 client_secret */
export class MicrosoftOAuthClient {
  readonly #endpoints: MicrosoftEndpoints;

  constructor(endpoints: MicrosoftEndpoints) {
    this.#endpoints = endpoints;
  }

  createAuthorizationRequest({ clientId, redirectUri, purpose, emailHint }: AuthorizationOptions): AuthorizationRequest {
    const state = randomBytes(24).toString('base64url');
    const codeVerifier = randomBytes(48).toString('base64url');
    const authorizationUrl = new URL(this.#endpoints.authorizeUrl);
    authorizationUrl.search = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: SCOPES[purpose],
      state,
      code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
      code_challenge_method: 'S256',
      // 浏览器里往往已登录其他微软账户，让用户明确选择，避免绑错邮箱
      prompt: 'select_account',
      ...(emailHint ? { login_hint: emailHint } : {}),
    }).toString();
    return { authorizationUrl: authorizationUrl.toString(), state, codeVerifier };
  }

  async exchangeCode(options: {
    clientId: string;
    redirectUri: string;
    purpose: OAuthPurpose;
    code: string;
    codeVerifier: string;
  }): Promise<AuthorizationResult> {
    const response = await this.#requestToken({
      client_id: options.clientId,
      grant_type: 'authorization_code',
      code: options.code,
      redirect_uri: options.redirectUri,
      code_verifier: options.codeVerifier,
      scope: SCOPES[options.purpose],
    });
    return { tokens: this.#toTokenSet(response, ''), email: readEmailFromIdToken(response.id_token) };
  }

  async refresh(clientId: string, purpose: OAuthPurpose, refreshToken: string): Promise<OAuthTokenSet> {
    const response = await this.#requestToken({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: SCOPES[purpose],
    });
    return this.#toTokenSet(response, refreshToken);
  }

  async #requestToken(form: Record<string, string>): Promise<TokenResponse> {
    let response: Response;
    try {
      response = await fetch(this.#endpoints.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(form),
        signal: AbortSignal.timeout(MAIL_POLICY.oauth.requestTimeoutMs),
      });
    } catch (error) {
      throw new AppError('MAIL_NETWORK_UNREACHABLE', { message: '连接不上 Microsoft 登录服务', cause: error });
    }
    const body = (await response.json().catch(() => ({}))) as TokenResponse;
    if (response.ok && body.access_token) {
      return body;
    }
    const detail = [body.error, body.error_description?.split('\n')[0]].filter(Boolean).join(' · ') || `HTTP ${response.status}`;
    // 用户改了密码、撤销授权或长期未使用时，刷新令牌会失效，只能重新登录
    const isGrantRevoked = body.error === 'invalid_grant' || body.error === 'interaction_required';
    throw new AppError(isGrantRevoked ? 'OAUTH_GRANT_EXPIRED' : 'OAUTH_AUTHORIZATION_FAILED', { detail });
  }

  #toTokenSet(response: TokenResponse, previousRefreshToken: string): OAuthTokenSet {
    return {
      accessToken: response.access_token ?? '',
      // 微软不保证每次都返回新的刷新令牌
      refreshToken: response.refresh_token ?? previousRefreshToken,
      expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000,
    };
  }
}

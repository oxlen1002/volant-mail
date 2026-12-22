import type { OAuthPurpose } from '@volant/shared/contracts';
import type { AppConfig } from '../../config/app-config.ts';

/** 提供授权登录的一方 */
export interface OAuthIssuer {
  name: 'Microsoft' | 'Google';
  authorizeUrl: string;
  tokenUrl: string;
  /** 本机回调地址使用的主机名 */
  redirectHost: 'localhost' | '127.0.0.1';
  /** 各家在标准参数之外的要求 */
  authorizationParameters: Record<string, string>;
  /** 换取令牌时是否要再次写明权限。微软据此决定令牌用于哪个资源，Google 的文档没有这个参数 */
  isScopeRequiredForToken: boolean;
}

/** 一种用途对应的授权：向谁申请、申请哪些权限 */
export interface OAuthPermission {
  issuer: OAuthIssuer;
  scope: string;
  /** 用户可以在同意页上单独取消勾选的权限，授权之后必须确认它确实给了 */
  revocableScope: string | null;
}

const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const MICROSOFT_IDENTITY_SCOPES = 'openid email profile offline_access';

export function createOAuthPermissions({ microsoft, google }: Pick<AppConfig, 'microsoft' | 'google'>): Record<OAuthPurpose, OAuthPermission> {
  const microsoftIssuer: OAuthIssuer = {
    name: 'Microsoft',
    authorizeUrl: microsoft.authorizeUrl,
    tokenUrl: microsoft.tokenUrl,
    // 微软只识别 localhost 形式的回环地址
    redirectHost: 'localhost',
    authorizationParameters: {
      response_mode: 'query',
      // 浏览器里往往已登录其他微软账户，让用户明确选择，避免绑错邮箱
      prompt: 'select_account',
    },
    isScopeRequiredForToken: true,
  };
  const googleIssuer: OAuthIssuer = {
    name: 'Google',
    authorizeUrl: google.authorizeUrl,
    tokenUrl: google.tokenUrl,
    // Google 建议桌面应用直接使用 IP 地址，避开本机的域名解析设置
    redirectHost: '127.0.0.1',
    authorizationParameters: {
      access_type: 'offline',
      // 曾经授权过的应用，不重新征得同意就拿不到新的刷新令牌
      prompt: 'consent',
    },
    isScopeRequiredForToken: false,
  };
  return {
    // 收发信与 Graph 属于不同的资源，微软不允许在同一次授权里混合申请
    mail: {
      issuer: microsoftIssuer,
      scope: `https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send ${MICROSOFT_IDENTITY_SCOPES}`,
      revocableScope: null,
    },
    'graph-send': {
      issuer: microsoftIssuer,
      scope: `https://graph.microsoft.com/Mail.Send ${MICROSOFT_IDENTITY_SCOPES}`,
      revocableScope: null,
    },
    // 只申请发信：拿到令牌的人也读不到任何邮件
    'gmail-send': {
      issuer: googleIssuer,
      scope: `openid email ${GMAIL_SEND_SCOPE}`,
      revocableScope: GMAIL_SEND_SCOPE,
    },
  };
}

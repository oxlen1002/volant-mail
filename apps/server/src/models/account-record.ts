import type { GoogleApplication, OutgoingChannel } from '@volant/shared/contracts';
import type { AuthMethod, ProviderId, ServerEndpoint } from '@volant/shared/providers';

export interface AccountRecord {
  id: string;
  email: string;
  displayName: string;
  providerId: ProviderId;
  authMethod: AuthMethod;
  imap: ServerEndpoint;
  imapUsername: string;
  smtp: ServerEndpoint;
  smtpUsername: string;
  useProxy: boolean;
  outgoingChannel: OutgoingChannel;
  signatureHtml: string;
  sortOrder: number;
  lastSyncedAt: number | null;
  createdAt: number;
}

export interface OAuthTokenSet {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/** 经 Gmail 接口发信的授权。收信仍使用应用密码，两者互不影响 */
export interface GmailSendGrant {
  application: GoogleApplication;
  tokens: OAuthTokenSet;
}

/** 加密后存入数据库；明文只在建立连接的瞬间存在于内存 */
export type AccountCredential =
  /** 1.1.0 之前保存的凭据没有 gmailSend 字段 */
  | { kind: 'password'; password: string; gmailSend?: GmailSendGrant | null }
  | { kind: 'oauth2'; mail: OAuthTokenSet; graphSend: OAuthTokenSet | null };

import type { OutgoingChannel } from '@volant/shared/contracts';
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

/** 加密后存入数据库；明文只在建立连接的瞬间存在于内存 */
export type AccountCredential =
  | { kind: 'password'; password: string }
  | { kind: 'oauth2'; mail: OAuthTokenSet; graphSend: OAuthTokenSet | null };

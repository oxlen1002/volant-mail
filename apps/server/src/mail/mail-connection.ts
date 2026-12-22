import type { ProviderTraits, ServerEndpoint } from '@volant/shared/providers';

export type MailAuthentication =
  | { kind: 'password'; password: string }
  | { kind: 'oauth2'; accessToken: string; expiresAt: number };

export interface MailConnectionOptions {
  endpoint: ServerEndpoint;
  username: string;
  authentication: MailAuthentication;
  /** 为空表示直连 */
  proxyUrl: string | null;
}

export interface ImapConnectionOptions extends MailConnectionOptions {
  traits: ProviderTraits;
}

const LOOPBACK_HOST_PATTERN = /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i;

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOST_PATTERN.test(host);
}

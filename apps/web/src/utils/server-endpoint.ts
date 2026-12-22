import type { ServerPair } from '@volant/shared/contracts';
import type { ConnectionSecurity, ServerEndpoint, ServerProfile } from '@volant/shared/providers';

/** 表单里的服务器地址，端口保留为文字以便逐字输入 */
export interface EndpointFields {
  host: string;
  port: string;
  security: ConnectionSecurity;
}

export interface ServerFields {
  imap: EndpointFields;
  smtp: EndpointFields;
}

export const SECURITY_OPTIONS: ReadonlyArray<{ value: ConnectionSecurity; label: string }> = [
  { value: 'tls', label: 'SSL/TLS' },
  { value: 'starttls', label: 'STARTTLS' },
  { value: 'none', label: '不加密（仅限本机）' },
];

const MAX_PORT = 65_535;

export function createEmptyServerFields(): ServerFields {
  return { imap: { host: '', port: '993', security: 'tls' }, smtp: { host: '', port: '465', security: 'tls' } };
}

function toEndpointFields({ host, port, security }: ServerEndpoint): EndpointFields {
  return { host, port: String(port), security };
}

export function toServerFields(servers: ServerPair): ServerFields {
  return { imap: toEndpointFields(servers.imap), smtp: toEndpointFields(servers.smtp) };
}

export function profileToServerFields(profile: ServerProfile): ServerFields {
  const [preferredSmtp] = profile.smtp;
  return preferredSmtp ? toServerFields({ imap: profile.imap, smtp: preferredSmtp }) : createEmptyServerFields();
}

function toEndpoint({ host, port, security }: EndpointFields): ServerEndpoint | null {
  const portNumber = Number(port);
  const isValid = host.trim() !== '' && Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= MAX_PORT;
  return isValid ? { host: host.trim(), port: portNumber, security } : null;
}

/** 任一项没有填完整时返回 null */
export function toServerPair(fields: ServerFields): ServerPair | null {
  const imap = toEndpoint(fields.imap);
  const smtp = toEndpoint(fields.smtp);
  return imap && smtp ? { imap, smtp } : null;
}

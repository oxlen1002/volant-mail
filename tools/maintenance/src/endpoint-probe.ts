import { once } from 'node:events';
import { connect } from 'node:net';
import type { ServerEndpoint } from '@volant/shared/providers';
import { openProxySocket } from '../../../apps/server/src/network/proxy-socket.ts';
import { LineSession } from './line-session.ts';

export type MailProtocol = 'IMAP' | 'SMTP';

export interface ProbeOptions {
  proxyUrl: string | null;
  timeoutMs: number;
}

export interface ProbeResult {
  isReachable: boolean;
  elapsedMs: number;
  /** 服务器支持的能力，或失败的原因 */
  detail: string;
}

/** 影响收发策略的能力，其余不展示 */
const NOTABLE_IMAP_CAPABILITIES = ['IDLE', 'MOVE', 'UIDPLUS', 'ID', 'CONDSTORE', 'AUTH=XOAUTH2', 'AUTH=PLAIN'];

async function openSession({ host, port, security }: ServerEndpoint, { proxyUrl, timeoutMs }: ProbeOptions): Promise<LineSession> {
  const signal = AbortSignal.timeout(timeoutMs);
  const socket = proxyUrl ? await openProxySocket(proxyUrl, { host, port }, timeoutMs) : connect({ host, port });
  try {
    if (!proxyUrl) {
      await once(socket, 'connect', { signal });
    }
    const session = new LineSession(socket, signal);
    if (security === 'tls') {
      await session.upgradeToTls(host);
    }
    return session;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

async function readSmtpReply(session: LineSession, expectedCode: string): Promise<string[]> {
  // 多行回复以“250-”开头，最后一行才是“250 ”
  const lines = await session.readUntil((line) => !/^\d{3}-/.test(line));
  if (!lines.at(-1)?.startsWith(expectedCode)) {
    throw new Error(`服务器回复：${lines.at(-1)}`);
  }
  return lines;
}

async function greetSmtp(session: LineSession): Promise<string[]> {
  session.writeLine('EHLO [127.0.0.1]');
  return readSmtpReply(session, '250');
}

async function inspectSmtp(session: LineSession, endpoint: ServerEndpoint): Promise<string> {
  await readSmtpReply(session, '220');
  let extensions = await greetSmtp(session);
  if (endpoint.security === 'starttls') {
    session.writeLine('STARTTLS');
    await readSmtpReply(session, '220');
    await session.upgradeToTls(endpoint.host);
    extensions = await greetSmtp(session);
  }
  session.writeLine('QUIT');
  return extensions.map((line) => line.slice(4)).find((line) => /^AUTH\b/i.test(line)) ?? '未声明 AUTH';
}

async function inspectImap(session: LineSession): Promise<string> {
  const greeting = await session.readLine();
  if (!/^\* (OK|PREAUTH)\b/i.test(greeting)) {
    throw new Error(`服务器回复：${greeting}`);
  }
  session.writeLine('A1 CAPABILITY');
  const lines = await session.readUntil((line) => line.startsWith('A1 '));
  session.writeLine('A2 LOGOUT');
  const capabilities = new Set(lines.join(' ').toUpperCase().split(/\s+/));
  return NOTABLE_IMAP_CAPABILITIES.filter((capability) => capabilities.has(capability)).join(' ');
}

function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const isTimeout = error.name === 'TimeoutError' || error.name === 'AbortError';
  // 同时尝试 IPv4 与 IPv6 失败时，只有错误码没有说明
  return isTimeout ? '连接超时' : error.message || ((error as NodeJS.ErrnoException).code ?? error.name);
}

/** 建立连接、校验证书并读取服务器能力。不登录，也不发送任何账户信息 */
export async function probeEndpoint(protocol: MailProtocol, endpoint: ServerEndpoint, options: ProbeOptions): Promise<ProbeResult> {
  const startedAt = performance.now();
  let session: LineSession | null = null;
  try {
    session = await openSession(endpoint, options);
    const detail = protocol === 'IMAP' ? await inspectImap(session) : await inspectSmtp(session, endpoint);
    return { isReachable: true, elapsedMs: Math.round(performance.now() - startedAt), detail };
  } catch (error) {
    return { isReachable: false, elapsedMs: Math.round(performance.now() - startedAt), detail: describeError(error) };
  } finally {
    session?.close();
  }
}

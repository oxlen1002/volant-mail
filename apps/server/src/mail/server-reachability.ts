import { once } from 'node:events';
import type { ServerEndpoint } from '@volant/shared/providers';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import { openConnection } from '../network/service-connection.ts';

/**
 * 邮件服务器此刻能否连上。只看握手或问候语，不登录。
 * 有的代理会先在本机接受连接再去转发，因此不能以 TCP 连接成功为准。
 */
export async function isServerReachable({ host, port, security }: ServerEndpoint, proxyUrl: string | null): Promise<boolean> {
  const timeoutMs = MAIL_POLICY.discovery.probeTimeoutMs;
  try {
    const isEncrypted = security === 'tls';
    const connection = await openConnection({ host, port, isEncrypted }, { proxyUrl, timeoutMs });
    try {
      if (!isEncrypted) {
        await once(connection, 'data', { signal: AbortSignal.timeout(timeoutMs) });
      }
      return true;
    } finally {
      connection.destroy();
    }
  } catch {
    return false;
  }
}

import type { ServerEndpoint } from '@volant/shared/providers';
import { AppError } from '../../utils/app-error.ts';
import type { MailConnectionOptions } from '../mail-connection.ts';
import { isConnectivityFailure, mapMailError } from '../mail-error-mapper.ts';
import { SmtpSession } from './smtp-session.ts';

export interface ConnectedSmtp {
  session: SmtpSession;
  endpoint: ServerEndpoint;
}

export function isSameEndpoint(left: ServerEndpoint, right: ServerEndpoint): boolean {
  return left.host === right.host && left.port === right.port && left.security === right.security;
}

/**
 * 依次尝试候选端口直到登录成功。
 * 不少网络只封禁其中某个端口；而密码错误换端口没有意义，立即返回以免触发锁定。
 */
export async function connectSmtp(
  options: Omit<MailConnectionOptions, 'endpoint'>,
  candidates: ServerEndpoint[],
): Promise<ConnectedSmtp> {
  let lastFailure = new AppError('SERVER_ENDPOINT_REQUIRED');
  const attempts: string[] = [];
  for (const endpoint of candidates) {
    try {
      return { session: await SmtpSession.open({ ...options, endpoint }), endpoint };
    } catch (error) {
      lastFailure = mapMailError(error);
      if (!isConnectivityFailure(lastFailure)) {
        throw lastFailure;
      }
      attempts.push(`${endpoint.host}:${endpoint.port} ${lastFailure.detail ?? lastFailure.message}`);
    }
  }
  // 逐个列出试过的端口，用户据此可以判断是某个端口被封，还是整台服务器都不通
  throw new AppError(lastFailure.code, { detail: attempts.join('；') || null, cause: lastFailure.cause });
}

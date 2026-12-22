import { PRODUCT_LATIN_NAME } from '@volant/shared/brand';
import { ImapFlow, type ImapFlowOptions } from 'imapflow';
import { APP_VERSION } from '../../config/app-config.ts';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import { withTimeout } from '../../utils/async-control.ts';
import type { Logger } from '../../utils/logger.ts';
import type { ImapConnectionOptions } from '../mail-connection.ts';
import { mapMailError } from '../mail-error-mapper.ts';

/** primary：长连接，负责推送与同步；interactive：响应用户操作；transient：下载或校验，用完即断 */
export type ImapConnectionPurpose = 'primary' | 'interactive' | 'transient';

/** ImapFlow 未在类型中公开的方法；调用前会检查是否存在，升级库后即使移除也不会崩溃 */
interface IdentifiableClient {
  requestId?: () => Promise<unknown>;
}

function buildClientOptions(options: ImapConnectionOptions, purpose: ImapConnectionPurpose): ImapFlowOptions {
  const { endpoint, authentication, traits } = options;
  const policy = MAIL_POLICY.connection;
  return {
    host: endpoint.host,
    port: endpoint.port,
    secure: endpoint.security === 'tls',
    // 选择 STARTTLS 时必须升级成功，避免中间人剥离加密后明文发送授权码
    doSTARTTLS: endpoint.security === 'starttls',
    auth: {
      user: options.username,
      ...(authentication.kind === 'password'
        ? { pass: authentication.password }
        : { accessToken: authentication.accessToken }),
    },
    clientInfo: { name: PRODUCT_LATIN_NAME, version: APP_VERSION, vendor: PRODUCT_LATIN_NAME, os: false },
    disableAutoIdle: purpose !== 'primary',
    autoIdleDelay: policy.autoIdleDelayMs,
    maxIdleTime: policy.idleRestartMs,
    missingIdleCommand: traits.pollCommand,
    connectionTimeout: policy.connectTimeoutMs,
    greetingTimeout: policy.greetingTimeoutMs,
    socketTimeout: policy.socketTimeoutMs,
    // 统一由上层记录日志，避免协议日志中出现邮件内容
    logger: false,
    ...(options.proxyUrl ? { proxy: options.proxyUrl } : {}),
    ...(authentication.kind === 'oauth2' ? { sessionExpires: authentication.expiresAt } : {}),
  };
}

async function identifyAfterLogin(client: ImapFlow): Promise<void> {
  const identifiable = client as unknown as IdentifiableClient;
  await identifiable.requestId?.();
}

/** 建立已登录的 IMAP 连接；失败时抛出统一错误，并保证不遗留半开的套接字 */
export async function openImapClient(
  options: ImapConnectionOptions,
  purpose: ImapConnectionPurpose,
  logger: Logger,
): Promise<ImapFlow> {
  const client = new ImapFlow(buildClientOptions(options, purpose));
  // 必须始终挂载监听，否则断线会成为未捕获异常导致进程退出；重连由 close 事件触发
  client.on('error', (error) => logger.debug({ err: error, purpose }, 'IMAP 连接异常'));
  try {
    await client.connect();
    if (options.traits.requiresIdAfterLogin) {
      await identifyAfterLogin(client);
    }
    return client;
  } catch (error) {
    client.close();
    throw mapMailError(error);
  }
}

export async function closeImapClient(client: ImapFlow): Promise<void> {
  try {
    await withTimeout(client.logout(), MAIL_POLICY.connection.logoutTimeoutMs, () => new Error('服务器没有回应登出'));
  } catch {
    client.close();
  }
}

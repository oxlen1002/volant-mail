import type { AccountStatus, FailureInfo } from '@volant/shared/contracts';
import type { ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import { AppError } from '../../utils/app-error.ts';
import { calculateBackoff, WakeableDelay } from '../../utils/async-control.ts';
import type { Logger } from '../../utils/logger.ts';
import type { ImapConnectionOptions } from '../mail-connection.ts';
import { mapMailError, requiresUserAction } from '../mail-error-mapper.ts';
import { closeImapClient, type ImapConnectionPurpose, openImapClient } from './imap-client-factory.ts';
import { OnDemandConnection } from './on-demand-connection.ts';

export interface AccountSessionHooks {
  /** 每次建连前都重新取一次，令牌刷新、授权码更新后立即生效 */
  resolveConnection: () => Promise<ImapConnectionOptions>;
  /** 首轮同步，完成后账户才算在线；抛错会进入重连 */
  onConnected: (client: ImapFlow) => Promise<void>;
  /** 首屏就绪后的后台工作，失败不影响在线状态 */
  onReady: (client: ImapFlow) => Promise<void>;
  /** 服务器推送收件箱有变化 */
  onInboxActivity: () => void;
  onStatusChange: (status: AccountStatus, failure: FailureInfo | null) => void;
}

/** 在线超过这段时间后断开，视为正常轮换而不是故障，立即重连且不提示离线 */
const STABLE_CONNECTION_MS = 30_000;

function waitForClose(client: ImapFlow): Promise<void> {
  return new Promise((resolve) => client.once('close', resolve));
}

/**
 * 单个账户的连接生命周期。
 * 主连接常驻收件箱接收推送；用户操作走按需连接，两者互不阻塞。
 */
export class AccountSession {
  readonly #hooks: AccountSessionHooks;
  readonly #logger: Logger;
  readonly #onDemand: OnDemandConnection;
  readonly #reconnectDelay = new WakeableDelay();
  #primary: ImapFlow | null = null;
  #lifecycle: Promise<void> | null = null;
  #isStopped = false;

  constructor(hooks: AccountSessionHooks, logger: Logger) {
    this.#hooks = hooks;
    this.#logger = logger;
    this.#onDemand = new OnDemandConnection({
      openClient: () => this.openClient('interactive'),
      keepAliveMs: MAIL_POLICY.connection.interactiveKeepAliveMs,
    });
  }

  /** 主连接当前可用时返回，供后台同步使用 */
  get primary(): ImapFlow | null {
    return this.#primary?.usable ? this.#primary : null;
  }

  /** 重复调用无副作用；因凭据问题停下后再次调用会重新开始 */
  start(): void {
    this.#lifecycle ??= this.#run().finally(() => {
      this.#lifecycle = null;
    });
  }

  async stop(): Promise<void> {
    this.#isStopped = true;
    this.#reconnectDelay.wake();
    const primary = this.#primary;
    this.#primary = null;
    await Promise.all([primary ? closeImapClient(primary) : undefined, this.#onDemand.close()]);
    await this.#lifecycle;
  }

  /** 结束当前的重连等待，用于用户点击“立即同步”或系统从睡眠恢复 */
  reconnectNow(): void {
    this.#reconnectDelay.wake();
  }

  /** 丢弃可能已失效的连接并立即重连 */
  renewConnection(): void {
    this.#primary?.close();
    this.#reconnectDelay.wake();
  }

  runInteractive<TResult>(task: (client: ImapFlow) => Promise<TResult>): Promise<TResult> {
    return this.#onDemand.run(task);
  }

  async openClient(purpose: ImapConnectionPurpose): Promise<ImapFlow> {
    return openImapClient(await this.#hooks.resolveConnection(), purpose, this.#logger);
  }

  async #run(): Promise<void> {
    let failedAttempts = 0;
    while (!this.#isStopped) {
      const connectedAt = Date.now();
      const failure = await this.#connectOnce();
      if (this.#isStopped) {
        return;
      }
      if (failure && requiresUserAction(failure)) {
        this.#hooks.onStatusChange('auth-required', failure.toFailure());
        return;
      }
      const wasStable = Date.now() - connectedAt > STABLE_CONNECTION_MS;
      failedAttempts = wasStable ? 0 : failedAttempts + 1;
      if (failure && !wasStable) {
        this.#hooks.onStatusChange('offline', failure.toFailure());
      }
      this.#logger.info({ failure: failure?.code, detail: failure?.detail, failedAttempts }, '主连接已断开，准备重连');
      await this.#reconnectDelay.wait(calculateBackoff(Math.max(0, failedAttempts - 1), MAIL_POLICY.retry));
    }
  }

  /** 建立一次连接并一直保持到断开；返回断开原因 */
  async #connectOnce(): Promise<AppError | null> {
    let client: ImapFlow | null = null;
    try {
      this.#hooks.onStatusChange('connecting', null);
      client = await this.openClient('primary');
      if (this.#isStopped) {
        return null;
      }
      this.#primary = client;
      const closed = waitForClose(client);
      this.#hooks.onStatusChange('syncing', null);
      await this.#hooks.onConnected(client);
      this.#hooks.onStatusChange('online', null);
      this.#watchInbox(client);
      void this.#hooks.onReady(client).catch((error: unknown) => {
        this.#logger.warn({ err: error }, '后台同步未完成，将在下次轮询时重试');
      });
      await closed;
      return new AppError('MAIL_NETWORK_UNREACHABLE', { message: '与邮件服务器的连接已断开' });
    } catch (error) {
      return mapMailError(error);
    } finally {
      this.#primary = null;
      client?.close();
    }
  }

  #watchInbox(client: ImapFlow): void {
    for (const eventName of ['exists', 'expunge', 'flags', 'highestModseq'] as const) {
      client.on(eventName, () => this.#hooks.onInboxActivity());
    }
  }
}

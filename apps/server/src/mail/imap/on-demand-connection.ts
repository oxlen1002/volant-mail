import type { ImapFlow } from 'imapflow';
import { isTransferInterruption, mapMailError } from '../mail-error-mapper.ts';
import { closeImapClient } from './imap-client-factory.ts';

interface OnDemandConnectionOptions {
  openClient: () => Promise<ImapFlow>;
  keepAliveMs: number;
}

/**
 * 首次使用时建立、空闲一段时间后自动断开的连接。
 * 打开邮件、移动、搜索等用户操作都走这里，不必排在后台同步后面等待。
 */
export class OnDemandConnection {
  readonly #openClient: () => Promise<ImapFlow>;
  readonly #keepAliveMs: number;
  #client: ImapFlow | null = null;
  #opening: Promise<ImapFlow> | null = null;
  #activeTaskCount = 0;
  #idleTimer: NodeJS.Timeout | null = null;

  constructor({ openClient, keepAliveMs }: OnDemandConnectionOptions) {
    this.#openClient = openClient;
    this.#keepAliveMs = keepAliveMs;
  }

  /** 任务必须可安全重复执行：复用的连接可能早已被 NAT 静默断开，此时会换新连接重试一次 */
  async run<TResult>(task: (client: ImapFlow) => Promise<TResult>): Promise<TResult> {
    const isReused = this.#client !== null;
    try {
      return await this.#execute(task);
    } catch (error) {
      const failure = mapMailError(error);
      if (isReused && isTransferInterruption(failure)) {
        this.#discard();
        return this.#execute(task);
      }
      throw failure;
    }
  }

  async close(): Promise<void> {
    this.#cancelIdleTimer();
    const client = this.#client ?? (await this.#opening?.catch(() => null));
    this.#client = null;
    if (client) {
      await closeImapClient(client);
    }
  }

  async #execute<TResult>(task: (client: ImapFlow) => Promise<TResult>): Promise<TResult> {
    this.#cancelIdleTimer();
    this.#activeTaskCount += 1;
    try {
      return await task(await this.#acquire());
    } catch (error) {
      throw mapMailError(error);
    } finally {
      this.#activeTaskCount -= 1;
      if (this.#activeTaskCount === 0) {
        this.#idleTimer = setTimeout(() => void this.close(), this.#keepAliveMs);
        this.#idleTimer.unref();
      }
    }
  }

  async #acquire(): Promise<ImapFlow> {
    if (this.#client?.usable) {
      return this.#client;
    }
    // 并发请求共用同一次建连，避免触发服务商的连接数限制
    this.#opening ??= this.#openClient().finally(() => {
      this.#opening = null;
    });
    const client = await this.#opening;
    if (this.#client !== client) {
      this.#client = client;
      client.once('close', () => {
        if (this.#client === client) {
          this.#client = null;
        }
      });
    }
    return client;
  }

  #discard(): void {
    this.#client?.close();
    this.#client = null;
  }

  #cancelIdleTimer(): void {
    if (this.#idleTimer) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = null;
    }
  }
}

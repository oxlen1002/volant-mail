import type { EventEmitter } from 'node:events';

/** 界面刷新或新窗口启动都需要一点时间，超过这个时间没有连上来才认为窗口已关闭 */
export const WINDOW_CLOSE_GRACE_MS = 8_000;

interface ConnectedClients {
  readonly clientCount: number;
  /** 最后一个界面断开时触发 */
  onEmpty: (listener: () => void) => void;
}

interface WindowLifetimeOptions {
  clients: ConnectedClients;
  onAllClosed: () => void;
}

/**
 * 判断应用窗口是否已经全部关闭。单看进程或单看连接都不可靠：
 * 有的浏览器关窗后仍驻留后台进程；而关窗后马上重开时，新进程会把窗口交给尚未退出的旧进程，自己立刻结束。
 */
export class WindowLifetime {
  readonly #clients: ConnectedClients;
  readonly #onAllClosed: () => void;
  #windowExpectedUntil = 0;
  #isClosed = false;

  constructor({ clients, onAllClosed }: WindowLifetimeOptions) {
    this.#clients = clients;
    this.#onAllClosed = onAllClosed;
    clients.onEmpty(() => this.#checkAfter(WINDOW_CLOSE_GRACE_MS));
  }

  /** 只关心浏览器进程的 exit 事件 */
  watchProcess(windowProcess: EventEmitter): void {
    const openedAt = Date.now();
    windowProcess.once('exit', () => {
      const isLikelyHandedOver = Date.now() - openedAt < WINDOW_CLOSE_GRACE_MS;
      this.#checkAfter(isLikelyHandedOver ? WINDOW_CLOSE_GRACE_MS : 0);
    });
  }

  /** 用户又启动了一次函达，新窗口正在路上；在它连上来之前不能退出 */
  expectWindow(): void {
    this.#windowExpectedUntil = Date.now() + WINDOW_CLOSE_GRACE_MS;
    this.#checkAfter(WINDOW_CLOSE_GRACE_MS);
  }

  #checkAfter(delayMs: number): void {
    setTimeout(() => {
      const isAwaitingWindow = Date.now() < this.#windowExpectedUntil;
      if (this.#isClosed || isAwaitingWindow || this.#clients.clientCount > 0) {
        return;
      }
      this.#isClosed = true;
      this.#onAllClosed();
    }, delayMs).unref();
  }
}

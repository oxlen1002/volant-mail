import type { EventEmitter } from 'node:events';

/** 界面刷新或新窗口启动都需要一点时间，超过这个时间没有连上来才认为窗口已关闭 */
export const WINDOW_CLOSE_GRACE_MS = 8_000;
/** 浏览器退出后，它与本服务的连接要稍后才会断开 */
export const BROWSER_EXIT_SETTLE_MS = 300;

interface ConnectedClients {
  readonly clientCount: number;
  /** 最后一个界面断开时触发 */
  onEmpty: (listener: () => void) => void;
}

interface WindowLifetimeOptions {
  clients: ConnectedClients;
  /** 留在后台的服务会反复打开与关闭窗口，每次全部关闭都会通知 */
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
  #isOpen = false;

  constructor({ clients, onAllClosed }: WindowLifetimeOptions) {
    this.#clients = clients;
    this.#onAllClosed = onAllClosed;
    clients.onEmpty(() => {
      // 连上来过就说明有窗口，哪怕它是用户自己从浏览器打开的
      this.#isOpen = true;
      this.#checkAfter(WINDOW_CLOSE_GRACE_MS);
    });
  }

  /** 有窗口开着，或者正在打开 */
  get isOpen(): boolean {
    return this.#isOpen || this.#clients.clientCount > 0;
  }

  /** 窗口正在打开，之后由浏览器的退出来判断关闭。这里不设时限：慢的电脑上，浏览器第一次启动可能要很久 */
  reportOpening(): void {
    this.#isOpen = true;
    this.#windowExpectedUntil = Date.now() + WINDOW_CLOSE_GRACE_MS;
  }

  /** 另一个进程正在为本实例打开窗口，看不到它的结果，过了宽限期还没有连上来就算没有打开 */
  expectWindow(): void {
    this.reportOpening();
    this.#checkAfter(WINDOW_CLOSE_GRACE_MS);
  }

  /** 窗口由 windowProcess 显示，只关心它的 exit 事件。刚打开就退出的，多半是把窗口交给了另一个进程，要等到宽限期满再判断 */
  watchProcess(windowProcess: EventEmitter): void {
    this.reportOpening();
    windowProcess.once('exit', () => this.#checkAfter(Math.max(BROWSER_EXIT_SETTLE_MS, this.#windowExpectedUntil - Date.now())));
  }

  /** 桌面程序看得到窗口，它的结论是确定的，不必等宽限期满 */
  reportAllClosed(): void {
    this.#windowExpectedUntil = 0;
    this.#checkAfter(BROWSER_EXIT_SETTLE_MS);
  }

  #checkAfter(delayMs: number): void {
    setTimeout(() => {
      const isAwaitingWindow = Date.now() < this.#windowExpectedUntil;
      if (!this.#isOpen || isAwaitingWindow || this.#clients.clientCount > 0) {
        return;
      }
      this.#isOpen = false;
      this.#onAllClosed();
    }, delayMs).unref();
  }
}

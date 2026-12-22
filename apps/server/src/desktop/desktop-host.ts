import { createInterface, type Interface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import type { WindowCommand } from './app-window.ts';

/** 桌面程序最迟 15 秒给出结果，这里再宽裕一些 */
const SHOW_WINDOW_TIMEOUT_MS = 20_000;
/** 关窗时界面会补存没写完的信，通常几百毫秒就够 */
const CLOSE_WINDOWS_TIMEOUT_MS = 4_000;
/** 系统代码页为 UTF-8 时，.NET 会在输入的开头写一个字节顺序标记 */
const BYTE_ORDER_MARK = /^\uFEFF/;

/** 请桌面程序去做的事。字段与 tools/packaging/native/launcher/HostMessage.cs 一一对应 */
export type HostInstruction =
  /** 服务已就绪。isResident 为 false 表示已有实例在运行，桌面程序做完手头的事就该退出 */
  | { type: 'started'; launchUrl: string; profileDirectory: string; isResident: boolean }
  /** 已有窗口时唤到最前，否则打开一个；窗口出现后回复 window-shown */
  | { type: 'show-window'; browserPath: string; arguments: string[] }
  /** 另一个进程正在为本实例打开窗口，请留意它的关闭；窗口出现后同样回复 window-shown */
  | { type: 'watch-window' }
  | { type: 'close-windows' }
  | { type: 'update-tray'; unreadCount: number; statusText: string }
  /** messageId 是点击通知后要打开的邮件，没有时只打开窗口 */
  | { type: 'notify'; title: string; text: string; messageId: number | null }
  | { type: 'set-login-item'; isEnabled: boolean };

/** 桌面程序转告的用户操作与窗口变化 */
export type HostReport =
  | { type: 'open'; messageId: number | null }
  | { type: 'compose' }
  | { type: 'synchronize' }
  | { type: 'exit' }
  | { type: 'window-shown'; isShown: boolean }
  | { type: 'windows-closed' };

type ReportOfType<TType extends HostReport['type']> = Extract<HostReport, { type: TType }>;

/** 桌面程序在写到一半时被结束，留下的最后一行并不完整，返回 null */
function parseReport(line: string): HostReport | null {
  try {
    return JSON.parse(line.replace(BYTE_ORDER_MARK, '')) as HostReport;
  } catch {
    return null;
  }
}

/**
 * 与启动本服务的桌面程序之间的通信：标准输入输出上每行一条 JSON。
 * 窗口、托盘与系统通知只有原生程序才能做好，何时做、做什么则一律由服务决定。
 */
export class DesktopHost {
  readonly #input: Readable;
  readonly #output: Writable;
  readonly #reportReader: Interface;
  readonly #listeners = new Set<(report: HostReport) => void>();
  readonly #disconnection = Promise.withResolvers<void>();
  #isConnected = true;

  constructor(input: Readable, output: Writable) {
    this.#input = input;
    this.#output = output;
    // 桌面程序被强行结束后写入会失败，以输入关闭为准统一处理
    output.on('error', () => undefined);
    this.#reportReader = createInterface({ input })
      .on('line', (line) => this.#receive(line))
      .once('close', () => {
        this.#isConnected = false;
        this.#disconnection.resolve();
      });
  }

  get isConnected(): boolean {
    return this.#isConnected;
  }

  /** 桌面程序已经不在了，例如被用户从任务管理器里结束 */
  get whenDisconnected(): Promise<void> {
    return this.#disconnection.promise;
  }

  send(instruction: HostInstruction): void {
    if (this.#isConnected) {
      this.#output.write(`${JSON.stringify(instruction)}\n`);
    }
  }

  /** 返回取消订阅的函数 */
  subscribe(listener: (report: HostReport) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 返回窗口是否已经显示 */
  showWindow({ browserPath, windowArguments }: WindowCommand): Promise<boolean> {
    return this.#requestWindow({ type: 'show-window', browserPath, arguments: windowArguments });
  }

  /** 等另一个进程打开的窗口出现，返回是否等到 */
  watchWindow(): Promise<boolean> {
    return this.#requestWindow({ type: 'watch-window' });
  }

  /** 等所有窗口关闭；有窗口迟迟不关时不再等待 */
  async closeWindows(): Promise<void> {
    const answer = this.#waitFor('windows-closed', CLOSE_WINDOWS_TIMEOUT_MS);
    this.send({ type: 'close-windows' });
    await answer;
  }

  /** 发完最后的内容并停止读取，之后本进程才能自然结束 */
  async disconnect(): Promise<void> {
    await new Promise<void>((resolve) => this.#output.write('', () => resolve()));
    this.#reportReader.close();
    this.#input.destroy();
  }

  async #requestWindow(instruction: HostInstruction): Promise<boolean> {
    const answer = this.#waitFor('window-shown', SHOW_WINDOW_TIMEOUT_MS);
    this.send(instruction);
    return (await answer)?.isShown ?? false;
  }

  #waitFor<TType extends HostReport['type']>(type: TType, timeoutMs: number): Promise<ReportOfType<TType> | null> {
    const { promise, resolve } = Promise.withResolvers<ReportOfType<TType> | null>();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    const unsubscribe = this.subscribe((report) => {
      if (report.type === type) {
        resolve(report as ReportOfType<TType>);
      }
    });
    void this.whenDisconnected.then(() => resolve(null));
    return promise.finally(() => {
      clearTimeout(timer);
      unsubscribe();
    });
  }

  #receive(line: string): void {
    const report = parseReport(line);
    if (report) {
      for (const listener of this.#listeners) {
        listener(report);
      }
    }
  }
}

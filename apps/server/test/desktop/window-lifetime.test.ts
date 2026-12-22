import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { BROWSER_EXIT_SETTLE_MS, WINDOW_CLOSE_GRACE_MS, WindowLifetime } from '../../src/desktop/window-lifetime.ts';

class FakeClients {
  clientCount = 0;
  #listeners: Array<() => void> = [];

  onEmpty(listener: () => void): void {
    this.#listeners.push(listener);
  }

  disconnectAll(): void {
    this.clientCount = 0;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

describe('应用窗口的关闭判定', () => {
  let windowProcess: EventEmitter;
  let clients: FakeClients;
  let lifetime: WindowLifetime;
  let closeCount: number;

  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    windowProcess = new EventEmitter();
    clients = new FakeClients();
    closeCount = 0;
    lifetime = new WindowLifetime({ clients, onAllClosed: () => (closeCount += 1) });
    lifetime.watchProcess(windowProcess);
  });

  afterEach(() => mock.timers.reset());

  it('用了一阵之后关闭窗口，随即退出', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.clientCount = 0;
    windowProcess.emit('exit', 0);
    mock.timers.tick(BROWSER_EXIT_SETTLE_MS);
    assert.equal(closeCount, 1);
  });

  it('浏览器退出时连接还没有断开，稍等片刻再判断', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    windowProcess.emit('exit', 0);
    mock.timers.tick(BROWSER_EXIT_SETTLE_MS / 2);
    clients.disconnectAll();
    mock.timers.tick(BROWSER_EXIT_SETTLE_MS / 2);
    assert.equal(closeCount, 1);
  });

  it('浏览器启动得再慢也一直等，不会在窗口出现之前退出', () => {
    mock.timers.tick(60_000);
    assert.equal(closeCount, 0);
    assert.equal(lifetime.isOpen, true);
  });

  it('留在后台之后可以再次打开，每次关闭各通知一次', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.disconnectAll();
    windowProcess.emit('exit', 0);
    mock.timers.tick(BROWSER_EXIT_SETTLE_MS);
    assert.equal(closeCount, 1);
    assert.equal(lifetime.isOpen, false);

    // 上一次关闭留下的检查此时才到期，不能影响刚打开的窗口
    lifetime.reportOpening();
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS - BROWSER_EXIT_SETTLE_MS);
    assert.equal(closeCount, 1);
    assert.equal(lifetime.isOpen, true);

    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.disconnectAll();
    lifetime.reportAllClosed();
    mock.timers.tick(BROWSER_EXIT_SETTLE_MS);
    assert.equal(closeCount, 2);
    mock.timers.tick(60_000);
    assert.equal(closeCount, 2);
  });

  it('桌面程序确认窗口已关闭时，刚打开的窗口也立即算作关闭', () => {
    mock.timers.tick(1_000);
    lifetime.reportAllClosed();
    mock.timers.tick(BROWSER_EXIT_SETTLE_MS);
    assert.equal(closeCount, 1);
  });

  it('窗口交给了已在运行的浏览器进程时，等界面连上来而不是退出', () => {
    mock.timers.tick(300);
    windowProcess.emit('exit', 0);
    mock.timers.tick(1_500);
    assert.equal(closeCount, 0);
    clients.clientCount = 1;
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS);
    assert.equal(closeCount, 0);
  });

  it('刷新页面造成的短暂断开不会退出', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.disconnectAll();
    mock.timers.tick(1_000);
    clients.clientCount = 1;
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS);
    assert.equal(closeCount, 0);
  });

  it('浏览器驻留后台时，以界面断开为准', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.disconnectAll();
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS);
    assert.equal(closeCount, 1);
  });

  it('宽限期将尽时用户重新启动，等新窗口连上来', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.disconnectAll();
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS - 200);
    lifetime.expectWindow();
    mock.timers.tick(700);
    assert.equal(closeCount, 0);
    clients.clientCount = 1;
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS);
    assert.equal(closeCount, 0);
  });

  it('等待的新窗口始终没有出现时照常退出，且只触发一次', () => {
    clients.clientCount = 1;
    mock.timers.tick(60_000);
    clients.disconnectAll();
    mock.timers.tick(1_000);
    lifetime.expectWindow();
    mock.timers.tick(WINDOW_CLOSE_GRACE_MS);
    assert.equal(closeCount, 1);
  });
});

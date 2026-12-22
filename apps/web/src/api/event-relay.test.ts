import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { EventRelay, type RelaySignal } from './event-relay.ts';
import { ControlledEventSource } from './testing/controlled-event-source.ts';

const REOPEN_DELAY_MS = 3_000;

describe('多个窗口共用的事件通道', () => {
  let relay: EventRelay;

  beforeEach(() => {
    ControlledEventSource.install();
    mock.timers.enable({ apis: ['setTimeout'] });
    relay = new EventRelay();
  });

  afterEach(() => {
    mock.timers.reset();
    ControlledEventSource.uninstall();
  });

  function openWindow(): { signals: RelaySignal[]; close: () => void; kinds: () => string[] } {
    const signals: RelaySignal[] = [];
    const close = relay.subscribe((signal) => signals.push(signal));
    return { signals, close, kinds: () => signals.map(({ kind }) => kind) };
  }

  it('无论开多少个窗口都只占用一条连接，事件人人有份', () => {
    const windows = Array.from({ length: 8 }, openWindow);
    ControlledEventSource.latest.succeed();
    ControlledEventSource.latest.deliver({ type: 'folders.changed', accountId: 'account-1' });

    assert.equal(ControlledEventSource.opened.length, 1);
    for (const { signals } of windows) {
      assert.deepEqual(signals, [{ kind: 'connected' }, { kind: 'event', event: { type: 'folders.changed', accountId: 'account-1' } }]);
    }
  });

  it('后来的窗口立刻得知已经连上，关掉的窗口不再收到事件', () => {
    const firstWindow = openWindow();
    ControlledEventSource.latest.succeed();
    const laterWindow = openWindow();
    assert.deepEqual(laterWindow.kinds(), ['connected']);

    firstWindow.close();
    ControlledEventSource.latest.deliver({ type: 'draft.removed', draftId: 'draft-1' });
    assert.deepEqual(firstWindow.kinds(), ['connected']);
    assert.deepEqual(laterWindow.kinds(), ['connected', 'event']);
  });

  it('网络中断时等浏览器自己重连，不另开连接', () => {
    const openedWindow = openWindow();
    ControlledEventSource.latest.succeed();
    ControlledEventSource.latest.interrupt();
    ControlledEventSource.latest.succeed();

    assert.deepEqual(openedWindow.kinds(), ['connected', 'interrupted', 'connected']);
    assert.equal(ControlledEventSource.opened.length, 1);
  });

  it('被拒绝后由窗口请求重开，几个窗口同时请求也只重开一次', () => {
    const openedWindow = openWindow();
    openWindow();
    ControlledEventSource.latest.refuse();
    assert.deepEqual(openedWindow.kinds(), ['refused']);

    relay.reopen();
    relay.reopen();
    mock.timers.tick(REOPEN_DELAY_MS);
    assert.equal(ControlledEventSource.opened.length, 2);
    ControlledEventSource.latest.succeed();
    assert.deepEqual(openedWindow.kinds(), ['refused', 'connected']);
  });

  it('用户重新打开 Volant Mail 后，新窗口让通道恢复，失效的旧窗口也会得知', () => {
    const expiredWindow = openWindow();
    ControlledEventSource.latest.refuse();
    openWindow();
    ControlledEventSource.latest.succeed();

    assert.equal(ControlledEventSource.opened.length, 2);
    assert.deepEqual(expiredWindow.kinds(), ['refused', 'connected']);
  });
});

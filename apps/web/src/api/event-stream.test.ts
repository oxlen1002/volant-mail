import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { settle } from '../stores/testing/service-stub.ts';
import type { RelaySignal } from './event-relay.ts';
import { EventStream } from './event-stream.ts';
import { ControlledEventSource } from './testing/controlled-event-source.ts';

const REOPEN_DELAY_MS = 3_000;

/** 代替浏览器的 SharedWorker，记录窗口发来的请求 */
class ControlledSharedWorker {
  static latest: ControlledSharedWorker;
  readonly requests: unknown[] = [];
  readonly port = {
    onmessage: null as ((message: { data: RelaySignal }) => void) | null,
    postMessage: (request: unknown) => this.requests.push(request),
    close: () => (this.port.onmessage = null),
  };
  onerror: (() => void) | null = null;

  constructor() {
    ControlledSharedWorker.latest = this;
  }

  signal(signal: RelaySignal): void {
    this.port.onmessage?.({ data: signal });
  }
}

describe('窗口收到的事件', () => {
  let stream: EventStream;
  let log: string[];
  let isSessionValid: boolean;

  beforeEach(() => {
    ControlledEventSource.install();
    Object.assign(globalThis, { SharedWorker: ControlledSharedWorker });
    mock.timers.enable({ apis: ['setTimeout'] });
    log = [];
    isSessionValid = true;
    stream = new EventStream();
    stream.on('draft.removed', ({ draftId }) => log.push(`草稿 ${draftId}`));
  });

  afterEach(() => {
    mock.timers.reset();
    ControlledEventSource.uninstall();
    Reflect.deleteProperty(globalThis, 'SharedWorker');
  });

  function connect(): void {
    stream.connect({
      onConnectionChange: (isConnected) => log.push(isConnected ? '已连上' : '已断开'),
      onReconnected: () => log.push('整体刷新'),
      verifySession: () => Promise.resolve(isSessionValid),
    });
  }

  it('只收到自己订阅的事件；第一次连上不刷新，断线重连后才整体刷新', () => {
    connect();
    const worker = ControlledSharedWorker.latest;
    worker.signal({ kind: 'connected' });
    worker.signal({ kind: 'event', event: { type: 'draft.removed', draftId: 'draft-1' } });
    worker.signal({ kind: 'event', event: { type: 'folders.changed', accountId: 'account-1' } });
    worker.signal({ kind: 'interrupted' });
    worker.signal({ kind: 'connected' });

    assert.deepEqual(log, ['已连上', '草稿 draft-1', '已断开', '已连上', '整体刷新']);
    assert.equal(ControlledEventSource.opened.length, 0, '窗口自己不另开连接');
  });

  it('被拒绝后先确认会话：仍然有效才请求重开', async () => {
    connect();
    const worker = ControlledSharedWorker.latest;
    isSessionValid = false;
    worker.signal({ kind: 'refused' });
    await settle();
    assert.deepEqual(worker.requests, []);

    isSessionValid = true;
    worker.signal({ kind: 'refused' });
    await settle();
    assert.equal(worker.requests.length, 1);
  });

  it('共用通道没能加载时改用窗口自己的连接，功能不受影响', async () => {
    connect();
    ControlledSharedWorker.latest.onerror?.();
    ControlledEventSource.latest.succeed();
    ControlledEventSource.latest.deliver({ type: 'draft.removed', draftId: 'draft-2' });
    ControlledEventSource.latest.refuse();
    await settle();
    mock.timers.tick(REOPEN_DELAY_MS);
    ControlledEventSource.latest.succeed();

    assert.deepEqual(log, ['已连上', '草稿 draft-2', '已断开', '已连上', '整体刷新']);
    assert.equal(ControlledEventSource.opened.length, 2);
  });

  it('浏览器不支持共用通道时直接使用窗口自己的连接', () => {
    Reflect.deleteProperty(globalThis, 'SharedWorker');
    connect();
    ControlledEventSource.latest.succeed();
    assert.deepEqual(log, ['已连上']);
  });
});

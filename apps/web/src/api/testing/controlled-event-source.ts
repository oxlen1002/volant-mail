import type { ServerEvent } from '@volant/shared/contracts';
import assert from 'node:assert/strict';

const { EventSource: originalEventSource } = globalThis;

/** 代替浏览器的 EventSource，由测试直接控制连接状态与收到的事件 */
export class ControlledEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static opened: ControlledEventSource[] = [];

  readyState = ControlledEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;

  constructor() {
    ControlledEventSource.opened.push(this);
  }

  static install(): void {
    ControlledEventSource.opened = [];
    Object.assign(globalThis, { EventSource: ControlledEventSource });
  }

  static uninstall(): void {
    Object.assign(globalThis, { EventSource: originalEventSource });
  }

  static get latest(): ControlledEventSource {
    const source = ControlledEventSource.opened.at(-1);
    assert.ok(source, '还没有打开过连接');
    return source;
  }

  succeed(): void {
    this.readyState = ControlledEventSource.OPEN;
    this.onopen?.();
  }

  /** 网络中断：浏览器会自己重连 */
  interrupt(): void {
    this.readyState = ControlledEventSource.CONNECTING;
    this.onerror?.();
  }

  /** 收到错误状态码：浏览器永久关闭这条连接 */
  refuse(): void {
    this.readyState = ControlledEventSource.CLOSED;
    this.onerror?.();
  }

  deliver(event: ServerEvent): void {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
}

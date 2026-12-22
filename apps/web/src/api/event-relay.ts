import type { ServerEvent } from '@volant/shared/contracts';

/** 事件通道发给各个窗口的消息 */
export type RelaySignal =
  | { kind: 'event'; event: ServerEvent }
  /** 已经连上；断线后重新连上时会再发一次 */
  | { kind: 'connected' }
  /** 连接中断，浏览器正在自动重连 */
  | { kind: 'interrupted' }
  /** 被服务端拒绝，不会自动重连，需要窗口确认会话后再请求 */
  | { kind: 'refused' };

type RelaySubscriber = (signal: RelaySignal) => void;

const EVENTS_URL = '/api/events';
const REOPEN_DELAY_MS = 3_000;

/**
 * 与本机服务之间的事件通道，由所有窗口共用。
 * 浏览器对同一地址最多同时保持 6 条连接，而事件通道会一直占住一条；
 * 如果每个窗口各开一条，窗口多了以后普通请求会永远排不上队，整个应用都会卡住。
 */
export class EventRelay {
  readonly #subscribers = new Set<RelaySubscriber>();
  #source: EventSource | null = null;
  #reopenTimer: ReturnType<typeof setTimeout> | null = null;

  /** 返回取消订阅的函数 */
  subscribe(subscriber: RelaySubscriber): () => void {
    this.#subscribers.add(subscriber);
    if (this.#source?.readyState === EventSource.OPEN) {
      subscriber({ kind: 'connected' });
    } else {
      this.#open();
    }
    return () => this.#subscribers.delete(subscriber);
  }

  /** 稍后重新打开被拒绝的通道；多个窗口同时请求只会打开一次 */
  reopen(): void {
    this.#reopenTimer ??= setTimeout(() => {
      this.#reopenTimer = null;
      this.#open();
    }, REOPEN_DELAY_MS);
  }

  #open(): void {
    if (this.#source) {
      return;
    }
    const source = new EventSource(EVENTS_URL);
    this.#source = source;
    source.onopen = () => this.#broadcast({ kind: 'connected' });
    source.onerror = () => {
      // 网络中断时浏览器会自己重连；收到错误状态码则永久关闭
      if (source.readyState === EventSource.CLOSED) {
        this.#source = null;
        this.#broadcast({ kind: 'refused' });
      } else {
        this.#broadcast({ kind: 'interrupted' });
      }
    };
    source.onmessage = (message: MessageEvent<string>) => {
      this.#broadcast({ kind: 'event', event: JSON.parse(message.data) as ServerEvent });
    };
  }

  #broadcast(signal: RelaySignal): void {
    for (const subscriber of this.#subscribers) {
      subscriber(signal);
    }
  }
}

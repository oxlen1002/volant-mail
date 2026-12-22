import type { ServerEvent } from '@volant/shared/contracts';
import type { FastifyReply } from 'fastify';
import type { EventBus } from '../events/event-bus.ts';

const HEARTBEAT_INTERVAL_MS = 25_000;
const RECONNECT_DELAY_MS = 1_500;

/** 把进程内事件以 SSE 推送给界面，并据此判断是否还有窗口开着。同一浏览器的所有窗口共用一条连接，因此连接数不等于窗口数 */
export class EventStreamHub {
  readonly #events: EventBus;
  readonly #emptyListeners = new Set<() => void>();
  #clientCount = 0;

  constructor(events: EventBus) {
    this.#events = events;
  }

  get clientCount(): number {
    return this.#clientCount;
  }

  /** 最后一个界面断开时触发 */
  onEmpty(listener: () => void): void {
    this.#emptyListeners.add(listener);
  }

  connect(reply: FastifyReply): void {
    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    raw.write(`retry: ${RECONNECT_DELAY_MS}\n\n`);
    const unsubscribe = this.#events.subscribe((event: ServerEvent) => {
      raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => raw.write(': ping\n\n'), HEARTBEAT_INTERVAL_MS);
    this.#clientCount += 1;
    raw.once('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      this.#clientCount -= 1;
      if (this.#clientCount === 0) {
        for (const listener of this.#emptyListeners) {
          listener();
        }
      }
    });
  }
}

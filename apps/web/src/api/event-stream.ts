import type { ServerEvent, ServerEventType } from '@volant/shared/contracts';
import { EventRelay, type RelaySignal } from './event-relay.ts';

type EventOfType<TType extends ServerEventType> = Extract<ServerEvent, { type: TType }>;
type EventHandler<TType extends ServerEventType> = (event: EventOfType<TType>) => void;
/** 内部统一按最宽的事件类型保存；分发时以 type 匹配，保证处理函数只会收到自己订阅的事件 */
type AnyEventHandler = (event: ServerEvent) => void;

interface EventStreamListeners {
  /** 断线后重新连上；期间错过的事件无法补发，需要整体刷新一次 */
  onReconnected: () => void;
  onConnectionChange: (isConnected: boolean) => void;
  /** 通道被服务端拒绝时，确认会话是否仍然有效；无效则不再重连 */
  verifySession: () => Promise<boolean>;
}

/** 请求重新打开事件通道 */
type RequestReopen = () => void;

type SignalHandler = (signal: RelaySignal) => void;

function openOwnRelay(handleSignal: SignalHandler): RequestReopen {
  const relay = new EventRelay();
  relay.subscribe(handleSignal);
  return () => relay.reopen();
}

/** 优先与其他窗口共用一条通道；浏览器不支持或没能加载时，退回到窗口自己的通道 */
function joinRelay(handleSignal: SignalHandler): RequestReopen {
  if (typeof SharedWorker === 'undefined') {
    return openOwnRelay(handleSignal);
  }
  const worker = new SharedWorker(new URL('./event-relay-worker.ts', import.meta.url), { type: 'module', name: 'volant-events' });
  let requestReopen: RequestReopen = () => worker.port.postMessage('reopen');
  worker.port.onmessage = ({ data }: MessageEvent<RelaySignal>) => handleSignal(data);
  worker.onerror = () => {
    worker.port.close();
    requestReopen = openOwnRelay(handleSignal);
  };
  return () => requestReopen();
}

/** 窗口一侧的事件入口：订阅、分发，并把连接状态告诉界面 */
export class EventStream {
  readonly #handlers = new Map<ServerEventType, Set<AnyEventHandler>>();
  #requestReopen: RequestReopen | null = null;
  #hasConnectedBefore = false;

  connect(listeners: EventStreamListeners): void {
    this.#requestReopen ??= joinRelay((signal) => this.#handleSignal(signal, listeners));
  }

  /** 返回取消订阅的函数 */
  on<TType extends ServerEventType>(type: TType, handler: EventHandler<TType>): () => void {
    const handlers = this.#handlers.get(type) ?? new Set<AnyEventHandler>();
    this.#handlers.set(type, handlers);
    const registeredHandler: AnyEventHandler = (event) => handler(event as EventOfType<TType>);
    handlers.add(registeredHandler);
    return () => handlers.delete(registeredHandler);
  }

  #handleSignal(signal: RelaySignal, listeners: EventStreamListeners): void {
    switch (signal.kind) {
      case 'event':
        this.#dispatch(signal.event);
        break;
      case 'connected':
        listeners.onConnectionChange(true);
        if (this.#hasConnectedBefore) {
          listeners.onReconnected();
        }
        this.#hasConnectedBefore = true;
        break;
      case 'interrupted':
        listeners.onConnectionChange(false);
        break;
      case 'refused':
        listeners.onConnectionChange(false);
        void this.#reopenIfAuthorized(listeners);
        break;
    }
  }

  async #reopenIfAuthorized(listeners: EventStreamListeners): Promise<void> {
    if (await listeners.verifySession()) {
      this.#requestReopen?.();
    }
  }

  #dispatch(event: ServerEvent): void {
    for (const handler of this.#handlers.get(event.type) ?? []) {
      handler(event);
    }
  }
}

export const eventStream = new EventStream();

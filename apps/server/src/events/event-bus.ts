import type { ServerEvent } from '@volant/shared/contracts';

type ServerEventListener = (event: ServerEvent) => void;

/** 进程内事件总线。服务层只管发布，SSE 与其他服务按需订阅，彼此不直接依赖 */
export class EventBus {
  readonly #listeners = new Set<ServerEventListener>();

  publish(event: ServerEvent): void {
    for (const listener of this.#listeners) {
      listener(event);
    }
  }

  subscribe(listener: ServerEventListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

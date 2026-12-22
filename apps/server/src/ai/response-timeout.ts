import { AppError } from '../utils/app-error.ts';

/** 到时间后以“AI 响应超时”为原因中止，用来限制一整项任务的时长 */
export function createDeadlineSignal(durationMs: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(new AppError('AI_RESPONSE_TIMEOUT')), durationMs).unref();
  return controller.signal;
}

/** 长时间收不到任何数据时中止单次请求；每收到一段数据就重新计时 */
export class IdleTimeout {
  readonly #controller = new AbortController();
  readonly #timer: NodeJS.Timeout;

  constructor(idleTimeoutMs: number) {
    this.#timer = setTimeout(() => this.#controller.abort(new AppError('AI_RESPONSE_TIMEOUT')), idleTimeoutMs);
  }

  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  touch(): void {
    this.#timer.refresh();
  }

  dispose(): void {
    clearTimeout(this.#timer);
  }
}

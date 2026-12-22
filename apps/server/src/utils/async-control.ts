/** 同一个键上的任务严格串行，不同键互不影响 */
export class KeyedMutex<TKey> {
  readonly #tails = new Map<TKey, Promise<unknown>>();

  async runExclusive<TResult>(key: TKey, task: () => Promise<TResult>): Promise<TResult> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    // 前一个任务失败不应影响后续任务
    const current = previous.then(task, task);
    const tail = current.catch(() => undefined);
    this.#tails.set(key, tail);
    try {
      return await current;
    } finally {
      if (this.#tails.get(key) === tail) {
        this.#tails.delete(key);
      }
    }
  }
}

/** 可被提前唤醒的等待，用于重连退避期间用户手动点击“立即同步” */
export class WakeableDelay {
  #finish: (() => void) | null = null;

  wait(durationMs: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.wake(), durationMs);
      this.#finish = () => {
        clearTimeout(timer);
        this.#finish = null;
        resolve();
      };
    });
  }

  wake(): void {
    this.#finish?.();
  }
}

/** 等待期间一旦中止就立即以中止原因失败，不必等满时长 */
export function waitUnlessAborted(durationMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', handleAbort);
      resolve();
    }, durationMs);
    if (signal.aborted) {
      handleAbort();
    } else {
      signal.addEventListener('abort', handleAbort, { once: true });
    }
  });
}

/** 合并短时间内的重复触发，只执行最后一次 */
export class Debouncer {
  readonly #delayMs: number;
  readonly #task: () => void;
  #timer: NodeJS.Timeout | null = null;

  constructor(delayMs: number, task: () => void) {
    this.#delayMs = delayMs;
    this.#task = task;
  }

  trigger(): void {
    this.cancel();
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#task();
    }, this.#delayMs);
  }

  cancel(): void {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }
}

/** 指数退避并加入抖动，避免多个账户在网络恢复的瞬间同时重连 */
export function calculateBackoff(attempt: number, policy: { baseDelayMs: number; maxDelayMs: number }): number {
  const exponentialDelay = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** attempt);
  return Math.round(exponentialDelay * (0.75 + Math.random() * 0.5));
}

export function chunk<TItem>(items: readonly TItem[], size: number): TItem[][] {
  const chunks: TItem[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

/** 按顺序取任务，同时最多执行 limit 个；任何一个失败后不再开始新的任务 */
export async function runConcurrently<TItem>(
  items: readonly TItem[],
  limit: number,
  work: (item: TItem) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const runNext = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await work(item);
      } catch (error) {
        queue.length = 0;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runNext));
}

export async function withTimeout<TResult>(
  promise: Promise<TResult>,
  timeoutMs: number,
  createError: () => Error,
): Promise<TResult> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(createError()), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

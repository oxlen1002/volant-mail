/**
 * 合并短时间内的多次触发：第一次触发后等待固定时间执行一次。
 * 与“每次触发都重新计时”不同，持续不断的事件也能保证按节奏执行。
 */
export function createCoalescer(delayMs: number, task: () => void): { trigger: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    trigger: () => {
      timer ??= setTimeout(() => {
        timer = null;
        task();
      }, delayMs);
    },
    cancel: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

/** 停止触发一段时间后才执行，适合输入框 */
export function createDebouncer(delayMs: number, task: () => void): { trigger: () => void; cancel: () => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return {
    cancel,
    trigger: () => {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        task();
      }, delayMs);
    },
    /** 有等待中的任务时立即执行 */
    flush: () => {
      if (timer !== null) {
        cancel();
        task();
      }
    },
  };
}

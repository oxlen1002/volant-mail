import { defineStore } from 'pinia';
import { ref } from 'vue';

export type ToastTone = 'info' | 'success' | 'danger';

export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}

export interface Toast {
  id: number;
  message: string;
  detail: string | null;
  tone: ToastTone;
  action: ToastAction | null;
  /** null 表示一直显示，直到用户关闭 */
  durationMs: number | null;
}

interface ToastOptions {
  detail?: string | null;
  action?: ToastAction;
  durationMs?: number | null;
  /** 相同 key 的提示互相替换，避免同一件事堆出一长串 */
  key?: string;
}

const DEFAULT_DURATION_MS = 4_000;
const FAILURE_DURATION_MS = 8_000;
const MAX_VISIBLE_TOASTS = 4;

export const useToastStore = defineStore('toast', () => {
  const toasts = ref<Toast[]>([]);
  const idByKey = new Map<string, number>();
  let nextId = 1;

  function dismiss(toastId: number): void {
    toasts.value = toasts.value.filter((toast) => toast.id !== toastId);
  }

  function push(tone: ToastTone, message: string, options: ToastOptions = {}): number {
    const id = nextId;
    nextId += 1;
    if (options.key) {
      dismiss(idByKey.get(options.key) ?? 0);
      idByKey.set(options.key, id);
    }
    const defaultDurationMs = tone === 'danger' ? FAILURE_DURATION_MS : DEFAULT_DURATION_MS;
    const toast: Toast = {
      id,
      message,
      detail: options.detail ?? null,
      tone,
      action: options.action ?? null,
      durationMs: options.durationMs === undefined ? defaultDurationMs : options.durationMs,
    };
    toasts.value = [...toasts.value, toast].slice(-MAX_VISIBLE_TOASTS);
    return id;
  }

  function dismissByKey(key: string): void {
    dismiss(idByKey.get(key) ?? 0);
  }

  return {
    toasts,
    dismiss,
    dismissByKey,
    info: (message: string, options?: ToastOptions) => push('info', message, options),
    success: (message: string, options?: ToastOptions) => push('success', message, options),
    danger: (message: string, options?: ToastOptions) => push('danger', message, options),
  };
});

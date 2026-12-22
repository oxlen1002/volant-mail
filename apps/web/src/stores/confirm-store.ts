import { defineStore } from 'pinia';
import { shallowRef } from 'vue';

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  isDanger?: boolean;
}

interface PendingConfirm extends ConfirmRequest {
  resolve: (isConfirmed: boolean) => void;
}

/** 以 Promise 的形式请求用户确认，调用处可以按顺序书写流程 */
export const useConfirmStore = defineStore('confirm', () => {
  const pending = shallowRef<PendingConfirm | null>(null);

  function settle(isConfirmed: boolean): void {
    pending.value?.resolve(isConfirmed);
    pending.value = null;
  }

  function ask(request: ConfirmRequest): Promise<boolean> {
    settle(false);
    return new Promise((resolve) => {
      pending.value = { ...request, resolve };
    });
  }

  return { pending, ask, settle };
});

import type { Preferences } from '@volant/shared/contracts';
import { computed, type WritableComputedRef } from 'vue';
import { describeFailure } from '../api/http-client.ts';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { useToastStore } from '../stores/toast-store.ts';

/** 把一项偏好设置绑定到控件：改动立即生效并保存，失败时自动恢复并提示 */
export function usePreferenceField<TKey extends keyof Preferences>(key: TKey): WritableComputedRef<Preferences[TKey]> {
  const store = usePreferenceStore();
  const toasts = useToastStore();
  return computed({
    get: () => store.preferences[key],
    set: (value) => {
      store.update({ [key]: value }).catch((error: unknown) => {
        const { message, detail } = describeFailure(error);
        toasts.danger(`设置没有保存：${message}`, { detail });
      });
    },
  });
}

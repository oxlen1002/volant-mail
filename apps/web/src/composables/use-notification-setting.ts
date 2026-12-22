import { computed, ref, type ComputedRef, type WritableComputedRef } from 'vue';
import { useSystemStore } from '../stores/system-store.ts';
import { getNotificationPermission, requestNotificationPermission } from './use-desktop-notifications.ts';
import { usePreferenceField } from './use-preference-field.ts';

interface NotificationSetting {
  isOn: WritableComputedRef<boolean>;
  isAvailable: ComputedRef<boolean>;
  hint: ComputedRef<string>;
}

const DEFAULT_HINT = '窗口不在前台时，新邮件会弹出系统通知';

/** “新邮件通知”开关。桌面程序弹出的通知不需要授权；直接在浏览器里使用时，要先取得浏览器的同意 */
export function useNotificationSetting(): NotificationSetting {
  const system = useSystemStore();
  const preference = usePreferenceField('desktopNotifications');
  const permission = ref(getNotificationPermission());
  const isPermitted = computed(() => system.hasDesktopHost || permission.value === 'granted');

  const isOn = computed({
    get: () => preference.value && isPermitted.value,
    set: async (isRequested) => {
      if (isRequested && !isPermitted.value) {
        permission.value = await requestNotificationPermission();
      }
      preference.value = isRequested && isPermitted.value;
    },
  });
  return {
    isOn,
    isAvailable: computed(() => isPermitted.value || permission.value === 'default'),
    hint: computed(() =>
      !isPermitted.value && permission.value === 'denied' ? '通知被浏览器拦截了，请在窗口菜单的网站设置里允许' : DEFAULT_HINT,
    ),
  };
}

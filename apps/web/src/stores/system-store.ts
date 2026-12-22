import type { SystemInfoDto } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { systemApi } from '../api/system-api.ts';

/** 程序的版本、数据与运行方式 */
export const useSystemStore = defineStore('system', () => {
  const info = shallowRef<SystemInfoDto | null>(null);
  /** 由桌面程序启动时才有托盘图标与系统通知，相关设置也才有意义 */
  const hasDesktopHost = computed(() => info.value?.hasDesktopHost ?? false);

  async function load(): Promise<void> {
    info.value = await systemApi.getInfo();
  }

  async function clearBodyCache(): Promise<void> {
    info.value = await systemApi.clearBodyCache();
  }

  return { info, hasDesktopHost, load, clearBodyCache };
});

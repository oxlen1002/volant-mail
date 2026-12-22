import type { Preferences, UpdatePreferencesBody } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { systemApi } from '../api/system-api.ts';

export const usePreferenceStore = defineStore('preference', () => {
  const loadedPreferences = shallowRef<Preferences | null>(null);

  /** 界面在偏好加载完成后才会挂载，因此读取时一定有值 */
  const preferences = computed<Preferences>(() => {
    if (!loadedPreferences.value) {
      throw new Error('偏好设置尚未加载');
    }
    return loadedPreferences.value;
  });

  async function load(): Promise<void> {
    loadedPreferences.value = await systemApi.getPreferences();
  }

  /** 先在界面上生效，保存失败时恢复原值并把错误交给调用方 */
  async function update(changes: UpdatePreferencesBody): Promise<void> {
    const previousPreferences = preferences.value;
    loadedPreferences.value = { ...previousPreferences, ...changes };
    try {
      loadedPreferences.value = await systemApi.updatePreferences(changes);
    } catch (error) {
      loadedPreferences.value = previousPreferences;
      throw error;
    }
  }

  return { preferences, load, update };
});

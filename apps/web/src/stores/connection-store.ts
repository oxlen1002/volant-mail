import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import { describeFailure, type DisplayFailure } from '../api/http-client.ts';
import { useAccountStore } from './account-store.ts';
import { useAiStore } from './ai-store.ts';
import { useDraftStore } from './draft-store.ts';
import { useFolderStore } from './folder-store.ts';
import { usePreferenceStore } from './preference-store.ts';
import { useSystemStore } from './system-store.ts';

/** 与本机服务的连接状态，以及进入界面前必须完成的加载 */
export const useConnectionStore = defineStore('connection', () => {
  const isReady = ref(false);
  const isSessionExpired = ref(false);
  /** 事件通道断开意味着后台服务已经退出或正在重启 */
  const isServiceConnected = ref(true);
  const bootstrapFailure = shallowRef<DisplayFailure | null>(null);

  async function loadEverything(): Promise<void> {
    await Promise.all([
      useAccountStore().load(),
      useFolderStore().load(),
      usePreferenceStore().load(),
      useDraftStore().load(),
      useAiStore().load(),
      useSystemStore().load(),
    ]);
  }

  async function bootstrap(): Promise<void> {
    bootstrapFailure.value = null;
    try {
      await loadEverything();
      isReady.value = true;
    } catch (error) {
      bootstrapFailure.value = describeFailure(error);
    }
  }

  /** 后台重新启动后，旧窗口的会话会失效。服务暂时连不上时先视为有效，等恢复后再判断 */
  async function verifySession(): Promise<boolean> {
    await useAccountStore().load().catch(() => undefined);
    return !isSessionExpired.value;
  }

  /** 断线期间的事件不会补发，重新连上后要全部重新拉取；能拉取成功说明用户已经重新进入，失效的旧窗口随之恢复 */
  async function resynchronize(): Promise<void> {
    await loadEverything();
    isSessionExpired.value = false;
  }

  return { isReady, isSessionExpired, isServiceConnected, bootstrapFailure, bootstrap, verifySession, resynchronize };
});

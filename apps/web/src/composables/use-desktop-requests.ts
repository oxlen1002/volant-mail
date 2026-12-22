import { onScopeDispose } from 'vue';
import { useRouter } from 'vue-router';
import { eventStream } from '../api/event-stream.ts';
import { systemApi } from '../api/system-api.ts';
import { useComposerStore } from '../stores/composer-store.ts';
import { useMessageNavigation } from './use-message-navigation.ts';

/** 执行用户在托盘图标或系统通知上的操作。窗口可能正是为此打开的，因此启动后也要领取一次 */
export function useDesktopRequests(): void {
  const router = useRouter();
  const composer = useComposerStore();
  const showMessage = useMessageNavigation();

  async function performRequest(): Promise<void> {
    // 首次导航完成之前跳转，会被随后完成的首次导航盖掉
    await router.isReady();
    const request = await systemApi.claimDesktopRequest().catch(() => null);
    if (request?.kind === 'compose') {
      await composer.openNew();
    } else if (request?.kind === 'open-message') {
      await showMessage(request.message);
    }
  }

  void performRequest();
  onScopeDispose(eventStream.on('desktop.requested', () => void performRequest()));
}

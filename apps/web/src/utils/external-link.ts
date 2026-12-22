import { systemApi } from '../api/system-api.ts';
import { describeFailure } from '../api/http-client.ts';
import { useToastStore } from '../stores/toast-store.ts';

/** 在系统浏览器里打开网址，失败时提示用户 */
export async function openExternalLink(url: string): Promise<void> {
  try {
    await systemApi.openExternal(url);
  } catch (error) {
    const { message, detail } = describeFailure(error);
    useToastStore().danger(`没能打开网页：${message}`, { detail });
  }
}

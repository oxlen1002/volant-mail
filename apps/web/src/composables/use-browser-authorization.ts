import type { OAuthStartDto } from '@volant/shared/contracts';
import { onScopeDispose, ref, type Ref } from 'vue';
import { eventStream } from '../api/event-stream.ts';
import { ApiError } from '../api/http-client.ts';
import { systemApi } from '../api/system-api.ts';

export interface AuthorizationGrant {
  /** 新账户才有；已有账户由服务端直接更新凭据 */
  grantId: string | null;
  email: string | null;
}

interface BrowserAuthorization {
  isWaiting: Readonly<Ref<boolean>>;
  /** start 向后端申请授权地址。用户放弃等待时返回 null */
  authorize: (start: () => Promise<OAuthStartDto>) => Promise<AuthorizationGrant | null>;
  cancel: () => void;
}

/** 在系统浏览器里登录 Microsoft 或 Google，并等待本机服务收到授权结果 */
export function useBrowserAuthorization(): BrowserAuthorization {
  const isWaiting = ref(false);
  let stopWaiting: (() => void) | null = null;

  function cancel(): void {
    stopWaiting?.();
  }

  async function authorize(start: () => Promise<OAuthStartDto>): Promise<AuthorizationGrant | null> {
    cancel();
    isWaiting.value = true;
    let unsubscribe: () => void = () => undefined;
    try {
      const { flowId, authorizationUrl } = await start();
      // 先订阅再打开浏览器：已登录的用户可能瞬间就完成授权
      const outcome = new Promise<AuthorizationGrant | null>((resolve, reject) => {
        stopWaiting = () => resolve(null);
        unsubscribe = eventStream.on('oauth.completed', (event) => {
          if (event.flowId !== flowId) {
            return;
          }
          if (event.failure) {
            reject(new ApiError(event.failure.code, event.failure.message, event.failure.detail));
          } else {
            resolve({ grantId: event.grantId, email: event.email });
          }
        });
      });
      await systemApi.openExternal(authorizationUrl);
      return await outcome;
    } finally {
      unsubscribe();
      stopWaiting = null;
      isWaiting.value = false;
    }
  }

  onScopeDispose(cancel);
  return { isWaiting, authorize, cancel };
}

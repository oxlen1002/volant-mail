import type { StartOAuthBody } from '@volant/shared/contracts';
import { onScopeDispose, ref, type Ref } from 'vue';
import { accountApi } from '../api/account-api.ts';
import { eventStream } from '../api/event-stream.ts';
import { ApiError } from '../api/http-client.ts';
import { systemApi } from '../api/system-api.ts';

export interface MicrosoftGrant {
  /** 新账户才有；已有账户由服务端直接更新凭据 */
  grantId: string | null;
  email: string | null;
}

interface MicrosoftOAuth {
  isWaiting: Readonly<Ref<boolean>>;
  /** 用户放弃等待时返回 null */
  authorize: (request: StartOAuthBody) => Promise<MicrosoftGrant | null>;
  cancel: () => void;
}

/** 在系统浏览器里登录 Microsoft，并等待本机服务收到授权结果 */
export function useMicrosoftOAuth(): MicrosoftOAuth {
  const isWaiting = ref(false);
  let stopWaiting: (() => void) | null = null;

  function cancel(): void {
    stopWaiting?.();
  }

  async function authorize(request: StartOAuthBody): Promise<MicrosoftGrant | null> {
    cancel();
    isWaiting.value = true;
    let unsubscribe: () => void = () => undefined;
    try {
      const { flowId, authorizationUrl } = await accountApi.startMicrosoftOAuth(request);
      // 先订阅再打开浏览器：已登录的用户可能瞬间就完成授权
      const outcome = new Promise<MicrosoftGrant | null>((resolve, reject) => {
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

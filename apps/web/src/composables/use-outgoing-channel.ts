import type { AccountDto, DraftDto, GoogleApplication, OutgoingChannel, WebSendAuthorizationDto } from '@volant/shared/contracts';
import { reactive, ref, shallowRef } from 'vue';
import { accountApi } from '../api/account-api.ts';
import { draftApi } from '../api/draft-api.ts';
import { describeFailure, type DisplayFailure } from '../api/http-client.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useDraftStore } from '../stores/draft-store.ts';
import { useToastStore } from '../stores/toast-store.ts';
import { findAccountRemedy } from '../utils/delivery-failure.ts';
import { joinWithSpacing } from '../utils/text-spacing.ts';
import { useBrowserAuthorization } from './use-browser-authorization.ts';

const CHANNEL_NAMES: Record<OutgoingChannel, string> = { smtp: 'SMTP', graph: 'Microsoft Graph', 'gmail-api': 'Gmail 接口' };

/** 更换一个账户的发信方式；走 HTTPS 接口的，先到系统浏览器里授权 */
export function useOutgoingChannel(getAccount: () => AccountDto) {
  const accounts = useAccountStore();
  const drafts = useDraftStore();
  const toasts = useToastStore();
  const browser = useBrowserAuthorization();

  const isChanging = ref(false);
  const failure = shallowRef<DisplayFailure | null>(null);

  async function resend(unsentDrafts: DraftDto[]): Promise<void> {
    for (const draft of unsentDrafts) {
      try {
        drafts.upsert(await draftApi.send(draft.id));
      } catch (error) {
        toasts.danger(`“${draft.subject || '（无主题）'}”没能重新寄出：${describeFailure(error).message}`);
      }
    }
  }

  /** 之前因为发信方式不通而失败的邮件，现在可以一起补寄；是否要寄由用户决定 */
  function announce(channel: OutgoingChannel): void {
    const account = getAccount();
    const unsentDrafts = drafts.failedDrafts.filter((draft) => draft.accountId === account.id && findAccountRemedy(draft.failure, account) !== null);
    const resending = { durationMs: null, action: { label: `重新寄出 ${unsentDrafts.length} 封`, run: () => resend(unsentDrafts) } };
    toasts.success(joinWithSpacing('以后通过', CHANNEL_NAMES[channel], '发信'), unsentDrafts.length > 0 ? resending : {});
  }

  /** change 返回 null 表示用户中途放弃 */
  async function perform(channel: OutgoingChannel, change: () => Promise<unknown>): Promise<boolean> {
    isChanging.value = true;
    failure.value = null;
    try {
      const isCompleted = (await change()) !== null;
      if (isCompleted) {
        announce(channel);
      }
      return isCompleted;
    } catch (error) {
      failure.value = describeFailure(error);
      return false;
    } finally {
      isChanging.value = false;
    }
  }

  function select(channel: OutgoingChannel): Promise<boolean> {
    return perform(channel, async () => {
      accounts.upsert(await accountApi.selectOutgoingChannel(getAccount().id, channel));
    });
  }

  function authorizeGraph(): Promise<boolean> {
    const { id, email } = getAccount();
    return perform('graph', () => browser.authorize(() => accountApi.startMicrosoftOAuth({ purpose: 'graph-send', emailHint: email, accountId: id })));
  }

  /** application 为空表示沿用上次登记的应用 */
  function authorizeGmail(application: GoogleApplication | null): Promise<boolean> {
    return perform('gmail-api', () => browser.authorize(() => accountApi.startGoogleOAuth({ accountId: getAccount().id, application })));
  }

  /** 读取失败时按“还没有授权”处理，用户照常走授权流程 */
  function readAuthorization(): Promise<WebSendAuthorizationDto> {
    return accountApi.getWebSendAuthorization(getAccount().id).catch(() => ({ isAuthorized: false, googleClientId: null }));
  }

  return reactive({
    isChanging,
    isWaitingForBrowser: browser.isWaiting,
    failure,
    select,
    authorizeGraph,
    authorizeGmail,
    readAuthorization,
    cancelAuthorization: browser.cancel,
  });
}

export type OutgoingChannelControl = ReturnType<typeof useOutgoingChannel>;

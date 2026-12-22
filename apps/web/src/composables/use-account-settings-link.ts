import { useRouter } from 'vue-router';
import { useDraftStore } from '../stores/draft-store.ts';
import { useToastStore } from '../stores/toast-store.ts';
import { type AccountTopic, getDeliveryToastKey } from '../utils/delivery-failure.ts';

/** 打开设置里的某个邮箱账户，供“去处理”之类的入口使用；指定 topic 时直接停在那一项 */
export function useAccountSettingsLink(): (accountId: string, topic?: AccountTopic) => void {
  const router = useRouter();
  const drafts = useDraftStore();
  const toasts = useToastStore();
  return (accountId, topic) => {
    // 已经去处理了，相应的提示不必再挡着设置页
    for (const draft of drafts.drafts.filter((item) => item.accountId === accountId)) {
      toasts.dismissByKey(getDeliveryToastKey(draft.id));
    }
    void router.push({ name: 'settings', params: { section: 'accounts' }, query: { account: accountId, ...(topic ? { topic } : {}) } });
  };
}

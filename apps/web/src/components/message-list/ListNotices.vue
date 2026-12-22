<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { IconName } from '../../constants/icons.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useConnectionStore } from '../../stores/connection-store.ts';
import { useDraftStore } from '../../stores/draft-store.ts';
import { useMailboxStore } from '../../stores/mailbox-store.ts';
import BaseIcon from '../base/BaseIcon.vue';

interface ListNotice {
  key: string;
  icon: IconName;
  message: string;
  detail?: string | null;
  tone: 'is-danger' | 'is-muted';
  action?: { label: string; run: () => void };
}

const router = useRouter();
const accounts = useAccountStore();
const connection = useConnectionStore();
const drafts = useDraftStore();
const mailbox = useMailboxStore();

const visibleAccounts = computed(() => accounts.accounts.filter(({ id }) => !mailbox.view.accountId || mailbox.view.accountId === id));

const signInNotices = computed<ListNotice[]>(() =>
  visibleAccounts.value
    .filter(({ status }) => status === 'auth-required')
    .map((account) => ({
      key: `auth-${account.id}`,
      icon: 'key',
      tone: 'is-danger',
      message: `${account.email} 需要重新登录`,
      detail: account.failure?.message ?? null,
      action: { label: '去处理', run: () => void router.push({ name: 'settings', params: { section: 'accounts' }, query: { account: account.id } }) },
    })),
);

/** 断网时所有账户会一起离线，合并成一条，不挤占列表 */
const offlineNotices = computed<ListNotice[]>(() => {
  const offlineAccounts = visibleAccounts.value.filter(({ status }) => status === 'offline');
  const [firstAccount] = offlineAccounts;
  if (!firstAccount) {
    return [];
  }
  const isSingle = offlineAccounts.length === 1;
  return [
    {
      key: 'offline',
      icon: 'wifi-slash',
      tone: 'is-muted',
      message: `${isSingle ? firstAccount.email : `${offlineAccounts.length} 个邮箱`}暂时离线，正在自动重连`,
      detail: isSingle
        ? [firstAccount.failure?.message, firstAccount.failure?.detail].filter(Boolean).join(' · ')
        : offlineAccounts.map(({ email }) => email).join('、'),
    },
  ];
});
const accountNotices = computed(() => [...signInNotices.value, ...offlineNotices.value]);

const deliveryNotices = computed<ListNotice[]>(() => {
  const isViewingDrafts = mailbox.view.scope === 'drafts';
  const openDrafts = { label: '查看', run: () => void router.push({ name: 'mail', params: { scope: 'drafts' } }) };
  const notices: ListNotice[] = [];
  if (drafts.failedDrafts.length > 0 && !isViewingDrafts) {
    notices.push({ key: 'failed-drafts', icon: 'warning', tone: 'is-danger', message: `${drafts.failedDrafts.length} 封邮件没有寄出`, action: openDrafts });
  }
  if (drafts.waitingDrafts.length > 0 && !isViewingDrafts) {
    notices.push({ key: 'waiting-drafts', icon: 'wifi-slash', tone: 'is-muted', message: `${drafts.waitingDrafts.length} 封邮件等待网络恢复后寄出`, action: openDrafts });
  }
  return notices;
});

const notices = computed<ListNotice[]>(() => {
  // 此时账户状态已经过时，由全局提示统一说明
  if (!connection.isServiceConnected) {
    return [];
  }
  const isRefreshFailureExplained = accountNotices.value.length > 0;
  const refreshFailure = mailbox.refreshFailure;
  return [
    ...accountNotices.value,
    ...deliveryNotices.value,
    ...(refreshFailure && !isRefreshFailureExplained
      ? [{ key: 'refresh', icon: 'wifi-slash', tone: 'is-muted', message: `没能刷新：${refreshFailure.message}`, detail: refreshFailure.detail, action: { label: '重试', run: () => void mailbox.refresh() } } satisfies ListNotice]
      : []),
  ];
});
</script>

<template>
  <ul v-if="notices.length > 0" class="notices">
    <li v-for="notice in notices" :key="notice.key" :class="notice.tone">
      <BaseIcon :name="notice.icon" :size="16" />
      <span v-tooltip="notice.detail ?? ''" class="truncate">{{ notice.message }}</span>
      <button v-if="notice.action" type="button" @click="notice.action.run">{{ notice.action.label }}</button>
    </li>
  </ul>
</template>

<style scoped>
.notices {
  display: grid;
  gap: 6px;
  padding: 0 12px 8px;
}

li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 0 6px 0 11px;
  border-radius: var(--radius-medium);
  font-size: 13px;
}

.is-danger {
  background: var(--danger-wash);
  color: var(--danger);
}

.is-muted {
  background: var(--surface-hover);
  color: var(--text-secondary);
}

li span {
  flex: 1;
}

li button {
  flex: none;
  height: 24px;
  padding: 0 9px;
  border-radius: var(--radius-small);
  color: inherit;
  font-weight: 600;
}

li button:hover {
  background: var(--surface-hover);
}
</style>

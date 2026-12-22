<script setup lang="ts">
import type { AccountDto } from '@volant/shared/contracts';
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { describeFailure } from '../../api/http-client.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';
import AccountEditor from './AccountEditor.vue';

const STATUS_LABELS: Record<AccountDto['status'], string> = {
  connecting: '正在连接',
  syncing: '正在同步',
  online: '已连接',
  offline: '离线，正在自动重连',
  'auth-required': '需要重新登录',
};

const route = useRoute();
const router = useRouter();
const accounts = useAccountStore();
const toasts = useToastStore();
const expandedId = ref<string | null>(null);

// 从列表里的“去处理”进来时，直接展开出问题的账户
watch(
  () => route.query.account,
  (accountId) => (expandedId.value = typeof accountId === 'string' ? accountId : expandedId.value),
  { immediate: true },
);

function toggle(accountId: string): void {
  expandedId.value = expandedId.value === accountId ? null : accountId;
}

async function move(accountId: string, targetIndex: number): Promise<void> {
  try {
    await accounts.reorder(accountId, targetIndex);
  } catch (error) {
    toasts.danger(`顺序没有保存：${describeFailure(error).message}`);
  }
}
</script>

<template>
  <section class="accounts">
    <ul v-if="accounts.accounts.length > 0">
      <li v-for="(account, index) in accounts.accounts" :key="account.id">
        <div class="summary">
          <ProviderStamp :provider-id="account.providerId" :width="30" />
          <button class="toggle" type="button" :aria-expanded="expandedId === account.id" @click="toggle(account.id)">
            <strong class="truncate">{{ account.email }}</strong>
            <small :class="{ 'is-alert': account.status === 'auth-required' }">{{ STATUS_LABELS[account.status] }}<template v-if="account.failure"> · {{ account.failure.message }}</template></small>
          </button>
          <span v-if="accounts.hasMultipleAccounts" class="order">
            <BaseIconButton icon="arrow-up" label="上移" :size="28" :icon-size="15" :disabled="index === 0" @click="move(account.id, index - 1)" />
            <BaseIconButton icon="arrow-down" label="下移" :size="28" :icon-size="15" :disabled="index === accounts.accounts.length - 1" @click="move(account.id, index + 1)" />
          </span>
          <BaseIcon class="caret" :class="{ 'is-open': expandedId === account.id }" name="caret-down" :size="14" />
        </div>
        <AccountEditor v-if="expandedId === account.id" :key="account.id" :account="account" />
      </li>
    </ul>
    <p v-else class="empty">还没有添加邮箱。</p>
    <BaseButton icon="plus" @click="router.push({ name: 'setup' })">添加邮箱</BaseButton>
  </section>
</template>

<style scoped>
.accounts {
  display: grid;
  gap: 16px;
  justify-items: start;
  padding-top: 8px;
}

ul {
  display: grid;
  width: 100%;
  gap: 10px;
}

li {
  border-radius: var(--radius-large);
  background: var(--surface-paper);
  box-shadow: 0 0 0 1px var(--line-soft);
}

.summary {
  position: relative;
  display: flex;
  align-items: center;
  gap: 13px;
  padding: 11px 16px;
}

.toggle {
  display: grid;
  flex: 1;
  min-width: 0;
}

/* 整行都可以点击展开 */
.toggle::after {
  position: absolute;
  inset: 0;
  border-radius: var(--radius-large);
  content: '';
}

.toggle:focus-visible {
  box-shadow: none;
}

.toggle:focus-visible::after {
  box-shadow: var(--focus-ring);
}

.toggle strong {
  font-weight: 600;
}

.toggle small {
  color: var(--text-tertiary);
  font-size: 12.5px;
}

.toggle .is-alert {
  color: var(--danger);
}

.caret {
  color: var(--text-tertiary);
  transition: transform var(--duration-normal);
}

.caret.is-open {
  transform: rotate(180deg);
}

/* 位于整行点击区域之上 */
.order {
  position: relative;
  z-index: 1;
  display: flex;
}

.empty {
  color: var(--text-secondary);
}
</style>

<script setup lang="ts">
import type { AccountDto } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';
import { computed, ref } from 'vue';
import type { AccountSetup } from '../../composables/use-account-setup.ts';
import { useOutgoingChannel } from '../../composables/use-outgoing-channel.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import BaseButton from '../base/BaseButton.vue';
import GoogleSendingForm from './GoogleSendingForm.vue';
import SetupFailure from './SetupFailure.vue';

/** 接入成功后的下一步；发信暂时不可用时在这里说明并给出补救办法 */
const { setup, account: createdAccount } = defineProps<{ setup: AccountSetup; account: AccountDto }>();
const emit = defineEmits<{ openInbox: [] }>();

const accounts = useAccountStore();
/** 改用其他发信方式后，状态以账户列表里的最新数据为准 */
const account = computed(() => accounts.accountById.get(createdAccount.id) ?? createdAccount);
const channel = useOutgoingChannel(() => account.value);
const isGoogleFormOpen = ref(false);

const outgoingFailure = computed(() => (account.value.outgoingChannel === 'smtp' ? setup.outgoingFailure : null));
const webSendChannel = computed(() => getProvider(account.value.providerId).webSendChannel);
const isRemediable = computed(() => outgoingFailure.value !== null && webSendChannel.value !== null);
const remedyDescription = computed(() => {
  if (webSendChannel.value === 'gmail-api') {
    return '收信正常，但当前网络拦截了 Gmail 的发信端口。可以改用 Google 官方的 Gmail 接口，通过 HTTPS 发信；如果你在用代理软件，也可以给 smtp.gmail.com 换一个放行发信端口的节点。';
  }
  const reason = outgoingFailure.value?.code === 'MAIL_SMTP_AUTH_DISABLED' ? '微软关闭了这个邮箱的 SMTP 发信权限' : '当前网络拦截了发信端口';
  return `收信正常。${reason}，再授权一次就可以改用 Microsoft Graph 发信。`;
});

function remedy(): void {
  if (webSendChannel.value === 'graph') {
    void channel.authorizeGraph();
  } else {
    isGoogleFormOpen.value = true;
  }
}
</script>

<template>
  <section class="completion">
    <h2>{{ account.email }} 已接入</h2>
    <template v-if="isRemediable">
      <p>{{ remedyDescription }}</p>
      <GoogleSendingForm v-if="isGoogleFormOpen" class="google-form" :email="account.email" :channel="channel" @enabled="isGoogleFormOpen = false" />
      <SetupFailure v-else-if="channel.failure" :failure="channel.failure" :is-proxy-configured="setup.isProxyConfigured" />
    </template>
    <p v-else-if="outgoingFailure">收信正常，但发信服务器暂时连不上（{{ outgoingFailure.message }}）。写好的信会排队，网络恢复后自动寄出。</p>
    <p v-else>正在取回最近的邮件，现在就可以打开收件箱。</p>
    <div class="actions">
      <BaseButton v-if="isRemediable && !isGoogleFormOpen" variant="primary" size="large" :is-loading="channel.isChanging" @click="remedy">改用 HTTPS 发信</BaseButton>
      <BaseButton :variant="isRemediable ? 'secondary' : 'primary'" size="large" @click="emit('openInbox')">打开收件箱</BaseButton>
      <BaseButton variant="quiet" size="large" @click="setup.startAnother()">再添加一个</BaseButton>
    </div>
  </section>
</template>

<style scoped>
.completion {
  display: grid;
  gap: 8px;
}

h2 {
  font: 900 24px/1.35 var(--font-display);
  overflow-wrap: anywhere;
}

p {
  color: var(--text-secondary);
}

.google-form {
  margin-top: 8px;
  padding: 16px 18px 18px;
  border-radius: var(--radius-medium);
  background: var(--surface-sunken);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
}
</style>

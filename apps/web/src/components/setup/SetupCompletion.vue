<script setup lang="ts">
import type { AccountSetup } from '../../composables/use-account-setup.ts';
import BaseButton from '../base/BaseButton.vue';
import SetupFailure from './SetupFailure.vue';

/** 接入成功后的下一步；发信暂时不可用时在这里说明并给出补救办法 */
defineProps<{ setup: AccountSetup }>();
const emit = defineEmits<{ openInbox: [] }>();
</script>

<template>
  <section class="completion">
    <h2>{{ setup.createdAccount?.email }} 已接入</h2>
    <p v-if="!setup.outgoingFailure">正在取回最近的邮件，现在就可以打开收件箱。</p>
    <template v-else-if="setup.outgoingFailure.code === 'MAIL_SMTP_AUTH_DISABLED'">
      <p>收信正常。微软关闭了这个邮箱的 SMTP 发信权限，再授权一次就可以改用 Microsoft Graph 发信。</p>
      <SetupFailure v-if="setup.failure" :failure="setup.failure" :is-proxy-configured="setup.isProxyConfigured" />
    </template>
    <p v-else>收信正常，但发信服务器暂时连不上（{{ setup.outgoingFailure.message }}）。写好的信会排队，网络恢复后自动寄出。</p>
    <div class="actions">
      <BaseButton
        v-if="setup.outgoingFailure?.code === 'MAIL_SMTP_AUTH_DISABLED'"
        variant="primary"
        size="large"
        :is-loading="setup.isWaitingForBrowser"
        @click="setup.authorizeGraphSending()"
      >
        授权发信
      </BaseButton>
      <BaseButton :variant="setup.outgoingFailure?.code === 'MAIL_SMTP_AUTH_DISABLED' ? 'secondary' : 'primary'" size="large" @click="emit('openInbox')">打开收件箱</BaseButton>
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

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 8px;
}
</style>

<script setup lang="ts">
import type { AccountDto } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { useRoute } from 'vue-router';
import { useOutgoingChannel } from '../../composables/use-outgoing-channel.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import type { AccountTopic } from '../../utils/delivery-failure.ts';
import BaseButton from '../base/BaseButton.vue';
import GoogleSendingForm from '../setup/GoogleSendingForm.vue';
import SetupFailure from '../setup/SetupFailure.vue';
import SettingRow from './SettingRow.vue';

/** 发信走 SMTP 还是服务商的 HTTPS 接口。只有提供接口的服务商才显示这一项 */
const { account } = defineProps<{ account: AccountDto }>();

const route = useRoute();
const preferences = usePreferenceStore();
const channel = useOutgoingChannel(() => account);
const section = useTemplateRef<HTMLElement>('section');
const isGoogleFormOpen = ref(false);

const webSendChannel = computed(() => getProvider(account.providerId).webSendChannel);
const description = computed(() => {
  switch (account.outgoingChannel) {
    case 'graph':
      return '正通过 Microsoft Graph（HTTPS）发信';
    case 'gmail-api':
      return '正通过 Gmail 接口（HTTPS）发信';
    default:
      return webSendChannel.value === 'graph'
        ? '正通过 SMTP 发信。微软停用了 SMTP，或发信端口被网络拦截时，可以改用 Microsoft Graph'
        : '正通过 SMTP 发信。发信端口被网络或代理拦截时，可以改走 Google 的 HTTPS 接口';
  }
});

function authorize(): void {
  if (webSendChannel.value === 'graph') {
    void channel.authorizeGraph();
  } else {
    isGoogleFormOpen.value = true;
  }
}

/** 以前授权过的直接启用，不必再走一遍浏览器 */
async function enableWebSending(): Promise<void> {
  const { isAuthorized } = await channel.readAuthorization();
  if (isAuthorized && webSendChannel.value && (await channel.select(webSendChannel.value))) {
    return;
  }
  authorize();
}

async function restoreSmtp(): Promise<void> {
  isGoogleFormOpen.value = false;
  await channel.select('smtp');
}

const OUTGOING_TOPIC: AccountTopic = 'outgoing';
// 从“没有寄出”的提示进来时，直接停在这一项
onMounted(() => {
  if (route.query.topic === OUTGOING_TOPIC) {
    section.value?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
});
</script>

<template>
  <section ref="section" class="outgoing">
    <SettingRow label="发信方式" :description="description">
      <div class="actions">
        <template v-if="account.outgoingChannel === 'smtp'">
          <BaseButton v-if="!isGoogleFormOpen" size="small" :is-loading="channel.isChanging" @click="enableWebSending">改用 HTTPS 发信</BaseButton>
          <BaseButton v-else size="small" variant="quiet" @click="isGoogleFormOpen = false">收起</BaseButton>
        </template>
        <template v-else>
          <BaseButton size="small" variant="quiet" :disabled="channel.isChanging" @click="restoreSmtp">改回 SMTP</BaseButton>
          <BaseButton v-if="!isGoogleFormOpen" size="small" :is-loading="channel.isChanging" @click="authorize">重新授权</BaseButton>
        </template>
      </div>
    </SettingRow>
    <div v-if="isGoogleFormOpen" class="google-panel">
      <GoogleSendingForm :email="account.email" :channel="channel" @enabled="isGoogleFormOpen = false" />
    </div>
    <template v-else>
      <p v-if="channel.isWaitingForBrowser" class="waiting">请在浏览器里完成授权。<button type="button" @click="channel.cancelAuthorization()">取消</button></p>
      <SetupFailure v-if="channel.failure" class="failure" :failure="channel.failure" :is-proxy-configured="preferences.preferences.proxyUrl !== ''" />
    </template>
  </section>
</template>

<style scoped>
.outgoing {
  border-top: 1px solid var(--line-soft);
}

.actions {
  display: flex;
  gap: 8px;
}

.google-panel {
  margin-bottom: 14px;
  padding: 16px 18px 18px;
  border-radius: var(--radius-medium);
  background: var(--surface-hover);
}

.waiting {
  padding-bottom: 12px;
  color: var(--text-secondary);
}

.waiting button {
  color: var(--accent);
  font-weight: 560;
}

.failure {
  margin-bottom: 14px;
}
</style>

<script setup lang="ts">
import { getAiService } from '@volant/shared/ai';
import { computed, ref } from 'vue';
import { describeFailure } from '../../api/http-client.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useAiStore } from '../../stores/ai-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { isProxyUrl, PROXY_URL_HINT } from '../../utils/proxy-url.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseTextField from '../base/BaseTextField.vue';
import MicrosoftClientForm from '../setup/MicrosoftClientForm.vue';

const accounts = useAccountStore();
const ai = useAiStore();
const preferences = usePreferenceStore();
const toasts = useToastStore();

const proxyUrl = ref(preferences.preferences.proxyUrl);
const proxyError = ref<string | null>(null);
const isSaving = ref(false);
const isChanged = computed(() => proxyUrl.value.trim() !== preferences.preferences.proxyUrl);
const proxiedNames = computed(() => [
  ...accounts.accounts.filter(({ useProxy }) => useProxy).map(({ email }) => email),
  ...ai.connections.filter(({ useProxy }) => useProxy).map(({ serviceId }) => getAiService(serviceId).name),
]);

async function saveProxy(): Promise<void> {
  const nextProxyUrl = proxyUrl.value.trim();
  if (nextProxyUrl && !isProxyUrl(nextProxyUrl)) {
    proxyError.value = PROXY_URL_HINT;
    return;
  }
  proxyError.value = null;
  isSaving.value = true;
  try {
    await preferences.update({ proxyUrl: nextProxyUrl });
    toasts.success(nextProxyUrl ? '代理地址已保存' : '已清除代理地址');
  } catch (error) {
    proxyError.value = describeFailure(error).message;
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <section class="network">
    <form class="proxy" novalidate @submit.prevent="saveProxy">
      <h3>代理</h3>
      <p>供需要代理才能访问的邮箱与 AI 服务使用，例如 Gmail 和 Claude。填写后，在各个账户或 AI 服务里单独打开“通过代理连接”。</p>
      <div class="entry">
        <BaseTextField v-model="proxyUrl" label="代理地址" type="url" placeholder="socks5://127.0.0.1:7890" maxlength="300" :error="proxyError" />
        <BaseButton class="save" variant="primary" type="submit" :disabled="!isChanged" :is-loading="isSaving">保存</BaseButton>
      </div>
      <p v-if="proxiedNames.length > 0" class="usage">正在使用代理：{{ proxiedNames.join('、') }}</p>
    </form>

    <section class="microsoft">
      <h3>Outlook 应用 ID</h3>
      <p>微软要求第三方客户端使用自己登记的应用 ID。登记免费，只需要一次，之后所有 Outlook 账户共用。</p>
      <MicrosoftClientForm @saved="toasts.success('应用 ID 已保存')" />
    </section>
  </section>
</template>

<style scoped>
.network {
  display: grid;
  gap: 34px;
  padding-top: 12px;
}

.proxy,
.microsoft {
  display: grid;
  gap: 8px;
}

.microsoft {
  gap: 12px;
}

h3 {
  font: 850 17px/1.4 var(--font-display);
}

p {
  color: var(--text-secondary);
}

.entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  margin-top: 6px;
}

.save {
  height: 36px;
  margin-top: 25px;
}

.usage {
  font-size: 13px;
}
</style>

<script setup lang="ts">
import { ref } from 'vue';
import { describeFailure } from '../../api/http-client.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { openExternalLink } from '../../utils/external-link.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseTextField from '../base/BaseTextField.vue';

/**
 * 微软要求每个客户端使用自己注册的应用 ID，没有可以公开共用的。
 * 注册免费且只需一次，之后所有 Outlook 账户共用。
 */
const emit = defineEmits<{ saved: [] }>();

const REGISTRATION_URL = 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade/quickStartType~/null/sourceType/Microsoft_AAD_IAM';
/** 微软对 localhost 回调地址忽略端口，因此登记时不需要写端口 */
const REDIRECT_URI = 'http://localhost/oauth/callback';
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const preferences = usePreferenceStore();
const toasts = useToastStore();

const clientId = ref(preferences.preferences.microsoftClientId);
const error = ref<string | null>(null);
const isSaving = ref(false);

async function copyRedirectUri(): Promise<void> {
  await navigator.clipboard.writeText(REDIRECT_URI);
  toasts.success('已复制回调地址');
}

async function save(): Promise<void> {
  const nextClientId = clientId.value.trim();
  if (!CLIENT_ID_PATTERN.test(nextClientId)) {
    error.value = '应用 ID 是一串 36 位的编号，形如 xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx';
    return;
  }
  error.value = null;
  isSaving.value = true;
  try {
    await preferences.update({ microsoftClientId: nextClientId });
    emit('saved');
  } catch (failure) {
    error.value = describeFailure(failure).message;
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <form class="client-form" @submit.prevent="save">
    <ol>
      <li>
        打开 Microsoft Entra 的“应用注册”，点击“新注册”
        <BaseButton size="small" icon="arrow-square-out" @click="openExternalLink(REGISTRATION_URL)">打开应用注册</BaseButton>
      </li>
      <li>账户类型选择“任何组织目录中的账户和个人 Microsoft 账户”</li>
      <li>
        重定向 URI 的平台选择“公共客户端/本机”，填入
        <span class="redirect-uri"><code>{{ REDIRECT_URI }}</code><BaseIconButton icon="copy-simple" label="复制回调地址" :size="26" :icon-size="15" @click="copyRedirectUri" /></span>
      </li>
      <li>注册完成后，复制概述页上的“应用程序(客户端) ID”粘贴到下面</li>
    </ol>
    <div class="entry">
      <BaseTextField v-model="clientId" label="应用程序(客户端) ID" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" maxlength="64" :error="error" />
      <BaseButton class="save" variant="primary" type="submit" :is-loading="isSaving" :disabled="!clientId.trim()">保存</BaseButton>
    </div>
  </form>
</template>

<style scoped>
.client-form {
  display: grid;
  gap: 14px;
}

ol {
  display: grid;
  gap: 8px;
  color: var(--text-secondary);
  counter-reset: step;
}

li {
  position: relative;
  padding-left: 24px;
  counter-increment: step;
}

li::before {
  position: absolute;
  left: 2px;
  color: var(--accent);
  content: counter(step);
  font: 600 14px/21px var(--font-postal);
}

li :deep(.button) {
  margin-left: 6px;
  vertical-align: middle;
}

.redirect-uri {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding-left: 8px;
  border-radius: var(--radius-small);
  background: var(--surface-hover);
  color: var(--text-primary);
}

code {
  font: 12.5px var(--font-code);
}

.entry {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 10px;
}

.save {
  height: 36px;
  margin-top: 25px;
}
</style>

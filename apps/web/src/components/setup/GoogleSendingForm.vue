<script setup lang="ts">
import type { GoogleApplication } from '@volant/shared/contracts';
import { computed, onMounted, reactive, ref, useTemplateRef } from 'vue';
import type { OutgoingChannelControl } from '../../composables/use-outgoing-channel.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { openExternalLink } from '../../utils/external-link.ts';
import { getGmailApiPageUrl, isGoogleClientId, parseGoogleClientFile } from '../../utils/google-application.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseTextField from '../base/BaseTextField.vue';
import SetupFailure from './SetupFailure.vue';
import StepList from './StepList.vue';

/**
 * 改用 Gmail 接口发信。Google 要求每个客户端使用自己登记的应用，没有可以公开共用的；
 * “个人模式”的应用只有登记它的账户能授权，因此每个 Gmail 账户各登记一次。
 */
const { email, channel } = defineProps<{ email: string; channel: OutgoingChannelControl }>();
const emit = defineEmits<{ enabled: [] }>();

const PERSONAL_MODE_URL = 'https://console.cloud.google.com/auth/overview/personal';
/** 正常的客户端文件不到 1 KB，选错了大文件时不必读进来 */
const MAX_CLIENT_FILE_BYTES = 64 * 1024;

const preferences = usePreferenceStore();
const fileInput = useTemplateRef<HTMLInputElement>('fileInput');

/** 上次授权时登记的应用；为空表示还没有登记过 */
const savedClientId = ref<string | null>(null);
const isReady = ref(false);
const isRegistering = ref(false);
const form = reactive({ clientId: '', clientSecret: '' });
const fieldErrors = reactive<{ clientId: string | null; clientSecret: string | null }>({ clientId: null, clientSecret: null });

const isRegistered = computed(() => savedClientId.value !== null && !isRegistering.value);
const currentClientId = computed(() => (isRegistered.value ? (savedClientId.value ?? '') : form.clientId.trim()));
/** 授权已经成功，只差启用接口，不必从头再来 */
const isApiDisabled = computed(() => channel.failure?.code === 'MAIL_API_DISABLED');

async function loadRegistration(): Promise<void> {
  savedClientId.value = (await channel.readAuthorization()).googleClientId;
  isRegistering.value = false;
}

onMounted(async () => {
  await loadRegistration();
  isReady.value = true;
});

async function importClientFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 清空选择，改好之后再选同一个文件也能触发
  input.value = '';
  if (!file) {
    return;
  }
  const result = parseGoogleClientFile(file.size > MAX_CLIENT_FILE_BYTES ? '' : await file.text());
  if ('problem' in result) {
    Object.assign(fieldErrors, { clientId: result.problem, clientSecret: null });
    return;
  }
  Object.assign(form, result.application);
  Object.assign(fieldErrors, { clientId: null, clientSecret: null });
}

/** 填写有误时返回 null，并标出是哪一项 */
function readApplication(): GoogleApplication | null {
  const application = { clientId: form.clientId.trim(), clientSecret: form.clientSecret.trim() };
  fieldErrors.clientId = isGoogleClientId(application.clientId) ? null : '客户端 ID 以 .apps.googleusercontent.com 结尾，请完整复制';
  fieldErrors.clientSecret = /^[\x21-\x7e]+$/.test(application.clientSecret) ? null : '请粘贴客户端密钥，中间不能有空格';
  return fieldErrors.clientId || fieldErrors.clientSecret ? null : application;
}

async function authorize(): Promise<void> {
  const application = isRegistered.value ? null : readApplication();
  if (!application && !isRegistered.value) {
    return;
  }
  if (await channel.authorizeGmail(application)) {
    emit('enabled');
  } else if (isApiDisabled.value) {
    await loadRegistration();
  }
}

async function verifyAgain(): Promise<void> {
  if (await channel.select('gmail-api')) {
    emit('enabled');
  }
}
</script>

<template>
  <form v-if="isReady" class="google-form" novalidate @submit.prevent="authorize">
    <p>
      Gmail 接口走网页用的 443 端口，能打开 Google 就能寄信。Google 要求邮件客户端使用你自己登记的应用：免费，几分钟就能办好，每个 Gmail 账户只需要一次。
    </p>

    <p v-if="isRegistered" class="registered">
      已登记应用 <code>{{ savedClientId }}</code>
      <button type="button" @click="isRegistering = true">更换</button>
    </p>
    <template v-else>
      <StepList>
        <li>
          打开 Google Cloud 的“个人模式”，用 {{ email }} 登录
          <BaseButton size="small" icon="arrow-square-out" @click="openExternalLink(PERSONAL_MODE_URL)">打开登记页面</BaseButton>
        </li>
        <li>应用类型选“桌面应用（Desktop app）”，勾选同意条款，点“继续（Continue）”</li>
        <li>
          在弹出的窗口里下载 JSON 文件，导入到这里；也可以手动粘贴
          <BaseButton size="small" icon="file-text" @click="fileInput?.click()">导入 JSON 文件</BaseButton>
          <input ref="fileInput" class="visually-hidden" type="file" accept="application/json,.json" tabindex="-1" aria-label="从 Google Cloud 下载的 JSON 文件" @change="importClientFile" />
          <div class="fields">
            <BaseTextField v-model="form.clientId" label="客户端 ID" placeholder="xxxx.apps.googleusercontent.com" maxlength="200" autocomplete="off" :error="fieldErrors.clientId" />
            <BaseTextField v-model="form.clientSecret" label="客户端密钥" type="password" placeholder="GOCSPX-" maxlength="200" autocomplete="off" :error="fieldErrors.clientSecret" />
          </div>
        </li>
        <li>
          为同一个项目启用 Gmail API
          <BaseButton size="small" icon="arrow-square-out" @click="openExternalLink(getGmailApiPageUrl(currentClientId))">打开启用页面</BaseButton>
        </li>
      </StepList>
    </template>

    <SetupFailure v-if="channel.failure" :failure="channel.failure" :is-proxy-configured="preferences.preferences.proxyUrl !== ''">
      <template v-if="isApiDisabled">
        <BaseButton size="small" icon="arrow-square-out" @click="openExternalLink(getGmailApiPageUrl(currentClientId))">打开启用页面</BaseButton>
        <BaseButton size="small" :is-loading="channel.isChanging" @click="verifyAgain">已启用，重新检测</BaseButton>
      </template>
    </SetupFailure>

    <footer>
      <BaseButton variant="primary" type="submit" :is-loading="channel.isChanging">使用 Google 授权</BaseButton>
      <p v-if="channel.isWaitingForBrowser">请在浏览器里完成授权。<button type="button" @click="channel.cancelAuthorization()">取消</button></p>
      <p v-else>只申请发送邮件的权限，授权信息加密保存在这台电脑上。</p>
    </footer>
  </form>
</template>

<style scoped>
.google-form {
  display: grid;
  gap: 14px;
}

p {
  color: var(--text-secondary);
}

code {
  color: var(--text-primary);
  font: 12.5px var(--font-code);
  overflow-wrap: anywhere;
}

p button {
  color: var(--accent);
  font-weight: 560;
}

.registered button {
  margin-left: 6px;
}

.fields {
  display: grid;
  flex: 1 0 100%;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: 10px;
  margin: 6px 0 3px;
}

footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

footer p {
  flex: 1 1 200px;
  font-size: 13px;
}

@media (max-width: 620px) {
  .fields {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

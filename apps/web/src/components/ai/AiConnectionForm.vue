<script setup lang="ts">
import { getAiService, type AiServiceId } from '@volant/shared/ai';
import type { ErrorCode } from '@volant/shared/errors';
import { computed, onMounted, reactive, ref, shallowRef, useTemplateRef } from 'vue';
import { describeFailure, type DisplayFailure } from '../../api/http-client.ts';
import { useAiStore } from '../../stores/ai-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { openExternalLink } from '../../utils/external-link.ts';
import { isProxyUrl, PROXY_URL_HINT } from '../../utils/proxy-url.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseSwitch from '../base/BaseSwitch.vue';
import BaseTextField from '../base/BaseTextField.vue';

/** 填写一家 AI 服务的 Key 与接口。提交后由后端用真实请求验证，通过才保存 */
type ConnectionField = 'apiKey' | 'baseUrl' | 'model' | 'proxyUrl';

/** 能归到某一项的错误直接标在那一项下面，其余显示在表单末尾 */
const FIELD_BY_ERROR_CODE: Partial<Record<ErrorCode, ConnectionField>> = {
  AI_KEY_REJECTED: 'apiKey',
  AI_ENDPOINT_INVALID: 'baseUrl',
  AI_MODEL_REQUIRED: 'model',
  AI_MODEL_UNAVAILABLE: 'model',
};
/** Key 只由可见的 ASCII 字符组成，与后端的校验一致 */
const INVALID_KEY_CHARACTER = /[^\x21-\x7e]/;

const { serviceId } = defineProps<{ serviceId: AiServiceId }>();
const isConnecting = defineModel<boolean>('isConnecting', { default: false });
const emit = defineEmits<{ connected: [] }>();

const ai = useAiStore();
const preferences = usePreferenceStore();

const service = computed(() => getAiService(serviceId));
const connection = ai.findConnection(serviceId);
const isLocal = computed(() => service.value.region === 'local');
const isCustom = computed(() => service.value.region === 'custom');
const isKeyVisible = ref(false);
const isAdvancedOpen = ref(false);

const form = reactive({
  apiKey: '',
  baseUrl: connection?.baseUrl ?? service.value.baseUrl,
  model: connection?.model ?? '',
  useProxy: connection?.useProxy ?? (service.value.region === 'overseas' && preferences.preferences.proxyUrl !== ''),
  proxyUrl: preferences.preferences.proxyUrl,
});
const fieldErrors = reactive<Record<ConnectionField, string | null>>({ apiKey: null, baseUrl: null, model: null, proxyUrl: null });
const failure = shallowRef<DisplayFailure | null>(null);

const hasSavedKey = computed(() => connection?.hasKey === true);
const keyHint = computed(() => {
  if (hasSavedKey.value) {
    return '已经保存过，留空则继续使用原来的';
  }
  return isCustom.value ? '本机运行的服务通常不需要，可以留空' : undefined;
});
const privacyNote = computed(() =>
  isLocal.value
    ? '模型在这台电脑上运行，邮件内容不会离开本机。'
    : `只有点“总结”或“翻译”时，那封邮件的文字才会发送给${isCustom.value ? '这个服务' : ` ${service.value.name}`}。Key 加密保存在这台电脑上。`,
);

function clearErrors(): void {
  Object.assign(fieldErrors, { apiKey: null, baseUrl: null, model: null, proxyUrl: null });
  failure.value = null;
}

function showFieldError(field: ConnectionField, message: string): void {
  fieldErrors[field] = message;
  isAdvancedOpen.value ||= field === 'baseUrl' || field === 'model';
}

function validate(): boolean {
  const apiKey = form.apiKey.trim();
  if (service.value.requiresKey && !apiKey && !hasSavedKey.value) {
    showFieldError('apiKey', '请粘贴 API Key');
  } else if (INVALID_KEY_CHARACTER.test(apiKey)) {
    showFieldError('apiKey', 'Key 里混进了空格或中文字符，请重新复制一次');
  }
  if (!form.baseUrl.trim()) {
    showFieldError('baseUrl', '请填写接口地址');
  }
  if (form.useProxy && !isProxyUrl(form.proxyUrl.trim())) {
    showFieldError('proxyUrl', PROXY_URL_HINT);
  }
  return Object.values(fieldErrors).every((error) => error === null);
}

async function connect(): Promise<void> {
  clearErrors();
  if (!validate()) {
    return;
  }
  isConnecting.value = true;
  try {
    const proxyUrl = form.proxyUrl.trim();
    if (form.useProxy && proxyUrl !== preferences.preferences.proxyUrl) {
      await preferences.update({ proxyUrl });
    }
    await ai.saveConnection(serviceId, {
      apiKey: form.apiKey.trim() || null,
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim() || null,
      useProxy: form.useProxy,
    });
    emit('connected');
  } catch (error) {
    const description = describeFailure(error);
    const field = FIELD_BY_ERROR_CODE[description.code as ErrorCode];
    if (field) {
      showFieldError(field, description.message);
    } else {
      failure.value = description;
    }
  } finally {
    isConnecting.value = false;
  }
}

/** 打开就能直接粘贴 */
const formElement = useTemplateRef<HTMLFormElement>('formElement');
onMounted(() => formElement.value?.querySelector('input')?.focus({ preventScroll: true }));
</script>

<template>
  <form ref="formElement" class="connection-form" novalidate @submit.prevent="connect">
    <p v-if="isLocal" class="guide">
      先在这台电脑上启动 {{ service.name }}，并下载一个模型。
      <button v-if="service.setupUrl" type="button" @click="openExternalLink(service.setupUrl)">还没有安装？<BaseIcon name="arrow-square-out" :size="14" /></button>
    </p>

    <BaseTextField v-if="isCustom || isLocal" v-model="form.baseUrl" label="接口地址" type="url" placeholder="https://api.example.com/v1" maxlength="300" :error="fieldErrors.baseUrl" />

    <div v-if="!isLocal" class="key">
      <BaseTextField
        v-model="form.apiKey"
        label="API Key"
        :type="isKeyVisible ? 'text' : 'password'"
        placeholder="粘贴到这里"
        autocomplete="off"
        maxlength="512"
        :hint="keyHint"
        :error="fieldErrors.apiKey"
      >
        <template #trailing>
          <BaseIconButton :icon="isKeyVisible ? 'eye-slash' : 'eye'" :label="isKeyVisible ? '隐藏' : '显示'" :size="28" :icon-size="16" @click="isKeyVisible = !isKeyVisible" />
        </template>
      </BaseTextField>
      <BaseButton v-if="service.setupUrl" class="get-key" icon="arrow-square-out" @click="openExternalLink(service.setupUrl)">获取 Key</BaseButton>
    </div>

    <BaseTextField v-if="isCustom" v-model="form.model" label="模型" placeholder="留空则自动挑选" maxlength="160" :error="fieldErrors.model" />

    <div v-if="service.region === 'overseas' || isCustom" class="proxy">
      <label class="switch-row">
        <span>通过代理连接<small>海外服务在国内通常需要</small></span>
        <BaseSwitch v-model="form.useProxy" label="通过代理连接" />
      </label>
      <BaseTextField v-if="form.useProxy" v-model="form.proxyUrl" label="代理地址" type="url" placeholder="socks5://127.0.0.1:7890" maxlength="300" hint="与邮箱共用，可以在“设置 › 网络”里修改" :error="fieldErrors.proxyUrl" />
    </div>

    <details v-if="!isCustom" class="advanced" :open="isAdvancedOpen" @toggle="isAdvancedOpen = ($event.target as HTMLDetailsElement).open">
      <summary><BaseIcon name="caret-right" :size="12" />指定模型{{ isLocal ? '' : '或接口地址' }}</summary>
      <div class="advanced-fields">
        <BaseTextField v-model="form.model" label="模型" placeholder="留空则自动挑选" maxlength="160" hint="连接之后也可以从列表里更换" :error="fieldErrors.model" />
        <BaseTextField v-if="!isLocal" v-model="form.baseUrl" label="接口地址" type="url" maxlength="300" :error="fieldErrors.baseUrl" />
      </div>
    </details>

    <div v-if="failure" class="failure" role="alert">
      <strong>{{ failure.message }}</strong>
      <p v-if="failure.detail">{{ failure.detail }}</p>
    </div>

    <footer>
      <p>{{ privacyNote }}</p>
      <BaseButton variant="primary" type="submit" :is-loading="isConnecting">{{ isConnecting ? '正在验证' : '连接' }}</BaseButton>
    </footer>
  </form>
</template>

<style scoped>
.connection-form {
  display: grid;
  gap: 16px;
}

.guide {
  color: var(--text-secondary);
}

.guide button {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--accent);
  font-weight: 600;
}

.key {
  display: flex;
  gap: 9px;
  align-items: flex-start;
}

.key > :first-child {
  flex: 1;
  min-width: 0;
}

.get-key {
  height: 36px;
  margin-top: 25px;
}

.proxy {
  display: grid;
  gap: 12px;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.switch-row small {
  display: block;
  color: var(--text-tertiary);
  font-size: 12.5px;
}

summary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  list-style: none;
  cursor: pointer;
}

summary:hover {
  color: var(--text-primary);
}

summary .icon {
  transition: rotate var(--duration-normal) var(--ease-out);
}

[open] > summary .icon {
  rotate: 90deg;
}

.advanced-fields {
  display: grid;
  gap: 12px;
  padding-top: 12px;
}

.failure {
  padding: 11px 14px;
  border-radius: var(--radius-medium);
  background: var(--danger-wash);
  color: var(--danger);
}

.failure p {
  margin-top: 2px;
  font: 12.5px/1.6 var(--font-code);
  overflow-wrap: anywhere;
}

footer {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
}

footer p {
  color: var(--text-tertiary);
  font-size: 12.5px;
}
</style>

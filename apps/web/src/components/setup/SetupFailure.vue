<script setup lang="ts">
import { computed } from 'vue';
import type { DisplayFailure } from '../../api/http-client.ts';
import BaseIcon from '../base/BaseIcon.vue';

const { failure, isProxyConfigured } = defineProps<{ failure: DisplayFailure; isProxyConfigured: boolean }>();

/** 错误码 → 下一步该做什么。服务器的原始回复另外展示，便于搜索或求助 */
const ADVICE: Partial<Record<DisplayFailure['code'], string>> = {
  MAIL_AUTH_FAILED: '多数邮箱不接受网页登录密码，请重新生成授权码后粘贴。刚生成的授权码可能要等一两分钟才生效。',
  MAIL_SERVICE_DISABLED: '到网页版的设置里开启 IMAP/SMTP 服务，然后再试一次。',
  MAIL_TLS_FAILED: '检查端口与加密方式是否匹配：993、465 对应 SSL/TLS，587 对应 STARTTLS。',
  MAIL_RATE_LIMITED: '短时间内尝试的次数太多，等几分钟再试。',
  MAIL_SMTP_BLOCKED: '换一个网络，或在代理软件里让发信服务器走别的节点，再试一次。',
  MAIL_API_DISABLED: '授权已经保存，不用重来。在启用页面点“启用”，等一两分钟后重新检测。',
  SERVER_ENDPOINT_REQUIRED: '在“服务器设置”里填写 IMAP 与 SMTP 地址。',
};
const PROXY_ADVICE = '如果这个邮箱在当前网络下需要代理，请在“服务器设置”里打开“通过代理连接”。';
const PROXY_MISSING_ADVICE = '如果这个邮箱在当前网络下需要代理，请先到“设置 → 网络”填写代理地址。';

const advice = computed(() => {
  if (failure.code === 'MAIL_NETWORK_UNREACHABLE' || failure.code === 'MAIL_CONNECTION_TIMEOUT') {
    return isProxyConfigured ? PROXY_ADVICE : PROXY_MISSING_ADVICE;
  }
  return ADVICE[failure.code] ?? null;
});
</script>

<template>
  <div class="failure" role="alert">
    <BaseIcon name="warning" :size="18" />
    <div>
      <p class="message">{{ failure.message }}</p>
      <p v-if="advice">{{ advice }}</p>
      <p v-if="failure.detail" class="detail">{{ failure.detail }}</p>
      <div v-if="$slots.default" class="actions"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.failure {
  display: flex;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-medium);
  background: var(--danger-wash);
}

.failure > .icon {
  margin-top: 1px;
  color: var(--danger);
}

.message {
  color: var(--danger);
  font-weight: 600;
}

p + p {
  margin-top: 3px;
}

.detail {
  color: var(--text-secondary);
  font: 12px/1.6 var(--font-code);
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

/* 各按钮都不需要显示时，不留下空白 */
.actions:empty {
  display: none;
}
</style>

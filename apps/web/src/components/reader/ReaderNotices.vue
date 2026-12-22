<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import type { MessageDetailDto } from '@volant/shared/contracts';
import { findClaimedAddress } from '@volant/shared/mail-address';
import { computed } from 'vue';
import type { RenderedMail } from '../../utils/mail-html.ts';
import BaseIcon from '../base/BaseIcon.vue';

const { message, mail } = defineProps<{ message: MessageDetailDto; mail: RenderedMail | null; areRemoteImagesAllowed: boolean }>();
const emit = defineEmits<{ showImages: []; trustSender: []; markNotJunk: [] }>();

const claimedAddress = computed(() => (message.from ? findClaimedAddress(message.from) : null));
</script>

<template>
  <div v-if="message.isUnreadable" class="notice" role="status">
    <BaseIcon name="info" :size="17" />
    <p>邮箱服务器没能取出这封信，它可能已经损坏。{{ PRODUCT_NAME }} 会定期重试，取到后自动换成原来的内容；着急的话，可以先到邮箱的网页版查看</p>
  </div>
  <div v-if="claimedAddress" class="notice is-danger" role="alert">
    <BaseIcon name="shield-warning" :size="18" />
    <p>
      <strong>留意冒名邮件</strong>
      显示名称写着 {{ claimedAddress }}，实际却来自 {{ message.from?.address }}。不要点击其中的链接，也不要提供密码。
    </p>
  </div>
  <div v-if="message.folderRole === 'junk'" class="notice">
    <BaseIcon name="warning-octagon" :size="17" />
    <p>这封信在垃圾邮件里。确认来源之前，不要点击链接或打开附件</p>
    <button type="button" @click="emit('markNotJunk')">不是垃圾邮件</button>
  </div>
  <div v-if="mail && mail.blockedImageCount > 0 && !areRemoteImagesAllowed" class="notice">
    <BaseIcon name="eye-slash" :size="17" />
    <p>为防止对方得知你何时读信，没有加载 {{ mail.blockedImageCount }} 张远程图片</p>
    <button type="button" @click="emit('showImages')">显示图片</button>
    <button v-if="message.from" type="button" @click="emit('trustSender')">总是信任该发件人</button>
  </div>
  <p v-else-if="mail && mail.trackerCount > 0" class="tracker">
    <BaseIcon name="eye-slash" :size="14" />已移除 {{ mail.trackerCount }} 个用来追踪阅读情况的隐形图片
  </p>
</template>

<style scoped>
.notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  padding: 8px 8px 8px 13px;
  border-radius: var(--radius-medium);
  background: var(--surface-sunken);
  color: var(--text-secondary);
  font-size: 13px;
}

.notice p {
  flex: 1;
  min-width: 14em;
}

.notice button {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-small);
  color: var(--accent);
  font-weight: 600;
}

.notice button:hover {
  background: var(--surface-hover);
}

.is-danger {
  align-items: flex-start;
  padding-block: 11px;
  background: var(--danger-wash);
  color: var(--danger);
}

.is-danger strong {
  display: block;
}

.tracker {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-tertiary);
  font-size: 12.5px;
}
</style>

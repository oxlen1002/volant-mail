<script setup lang="ts">
import type { MailAddress, MessageDetailDto, MessageSummaryDto } from '@volant/shared/contracts';
import { getShortName, isSameAddress } from '@volant/shared/mail-address';
import { extractDomain } from '@volant/shared/providers';
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue';
import { flyFromLandmark } from '../../composables/use-element-flight.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { formatFullTime } from '../../utils/date-format.ts';
import BaseIcon from '../base/BaseIcon.vue';
import PostmarkedStamp from '../brand/PostmarkedStamp.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';
import SenderSeal from '../brand/SenderSeal.vue';
import AddressDetails from './AddressDetails.vue';

const MAX_LISTED_RECIPIENTS = 3;

const { message, detail, translatedSubject, isSubjectPaired } = defineProps<{
  message: MessageSummaryDto;
  detail: MessageDetailDto | null;
  /** 没有翻译或正在看原文时为空 */
  translatedSubject: string | null;
  /** 对照模式：译文写在原主题下面 */
  isSubjectPaired: boolean;
}>();
const emit = defineEmits<{ composeTo: [address: MailAddress] }>();

const accounts = useAccountStore();
const isExpanded = ref(false);

const account = computed(() => accounts.accountById.get(message.accountId) ?? null);
const subject = computed(() => message.subject.trim() || '（无主题）');
const headline = computed(() => (isSubjectPaired ? null : translatedSubject) ?? subject.value);
const sender = computed<MailAddress>(() => message.from ?? { name: '未知发件人', address: '' });
const recipients = computed(() => [...message.to, ...(detail?.cc ?? [])]);

function describeRecipient(recipient: MailAddress): string {
  const isOwn = accounts.accounts.some(({ email }) => isSameAddress(email, recipient.address));
  return isOwn ? '我' : getShortName(recipient);
}

const recipientSummary = computed(() => {
  const listed = recipients.value.slice(0, MAX_LISTED_RECIPIENTS).map(describeRecipient).join('、');
  const isTruncated = recipients.value.length > MAX_LISTED_RECIPIENTS;
  return isTruncated ? `${listed} 等 ${recipients.value.length} 人` : listed || '（未注明收件人）';
});

const seal = useTemplateRef<InstanceType<typeof SenderSeal>>('seal');

function welcomeSender(): void {
  void flyFromLandmark(`sender-${message.id}`, seal.value?.$el);
}

onMounted(welcomeSender);
watch(
  () => message.id,
  () => {
    isExpanded.value = false;
    welcomeSender();
  },
  { flush: 'post' },
);
</script>

<template>
  <header class="envelope">
    <div class="face">
      <div class="writing">
        <h1 :key="`${message.id} ${headline}`">{{ headline }}</h1>
        <p v-if="isSubjectPaired && translatedSubject" class="subject-translation">{{ translatedSubject }}</p>
        <div class="sender">
          <SenderSeal ref="seal" :name="sender.name" :address="sender.address" :size="48" />
          <div class="sender-text">
            <p class="sender-line">
              <!-- 旁边就是真实地址，这里如实显示对方自称的名字 -->
              <strong>{{ sender.name.trim() || sender.address }}</strong>
              <span v-if="sender.name && sender.address" class="address">{{ sender.address }}</span>
            </p>
            <button class="recipient-line" type="button" :aria-expanded="isExpanded" @click="isExpanded = !isExpanded">
              <span class="truncate">写给 {{ recipientSummary }}</span>
              <span class="time">{{ formatFullTime(message.receivedAt) }}</span>
              <BaseIcon name="caret-down" :size="12" :class="{ 'is-flipped': isExpanded }" />
            </button>
          </div>
        </div>
      </div>
      <!-- 信封右上角：邮票是收信的邮箱，邮戳盖着真实的发件域名与时间 -->
      <div class="postage">
        <PostmarkedStamp :key="message.id" :postmark="{ domain: extractDomain(sender.address) || '未知来源', timestamp: message.receivedAt, size: 104 }" is-animated>
          <ProviderStamp v-if="account" :provider-id="account.providerId" :width="66" />
        </PostmarkedStamp>
      </div>
    </div>
    <AddressDetails v-if="isExpanded" :message="message" :detail="detail" @compose-to="emit('composeTo', $event)" />
  </header>
</template>

<style scoped>
.face {
  display: flex;
  gap: 24px;
  justify-content: space-between;
}

.writing {
  flex: 1;
  min-width: 0;
}

h1 {
  font: 880 31px/1.32 var(--font-display);
  letter-spacing: 0.005em;
  overflow-wrap: anywhere;
  text-spacing-trim: trim-start;
  text-wrap: pretty;
  animation: subject-rise 520ms 60ms var(--ease-out) both;
}

.subject-translation {
  margin-top: 6px;
  color: var(--accent);
  font: 750 20px/1.4 var(--font-display);
  overflow-wrap: anywhere;
  animation: subject-rise 520ms var(--ease-out) both;
}

@keyframes subject-rise {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}

.sender {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-top: 20px;
}

.sender-text {
  flex: 1;
  min-width: 0;
}

.sender-line {
  display: flex;
  flex-wrap: wrap;
  gap: 0 9px;
  align-items: baseline;
}

.sender-line strong {
  font-size: 16px;
  font-weight: 700;
}

.address {
  color: var(--text-tertiary);
  font-size: 13px;
  overflow-wrap: anywhere;
}

.recipient-line {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  color: var(--text-tertiary);
  font-size: 13px;
}

.recipient-line:hover {
  color: var(--text-primary);
}

.time::before {
  margin-right: 8px;
  content: '·';
}

.recipient-line .icon {
  transition: transform var(--duration-quick);
}

.recipient-line .is-flipped {
  transform: rotate(180deg);
}

.time {
  flex: none;
}

.postage {
  --postmark-top: 6px;
  --postmark-right: 34px;
  /* 等纸面翻开、邮票露出来再盖戳 */
  --postmark-delay: 300ms;

  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: flex-end;
  width: 168px;
  height: 116px;
  padding: 2px 2px 0 0;
}

@container reader (max-width: 640px) {
  h1 {
    font-size: 25px;
  }

  /* 地方不够时只露出邮票和压在上面的那部分邮戳 */
  .postage {
    align-self: start;
    width: auto;
    height: auto;
    overflow: hidden;
  }
}

@container reader (max-width: 460px) {
  .postage {
    display: none;
  }
}
</style>

<script setup lang="ts">
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { computed, ref } from 'vue';
import { useNow } from '../../composables/use-now.ts';
import { formatFullTime, formatListTime } from '../../utils/date-format.ts';
import { getShortName } from '../../utils/mail-address.ts';
import BaseIcon from '../base/BaseIcon.vue';
import SenderSeal from '../brand/SenderSeal.vue';

const MAX_COLLAPSED_COUNT = 4;

const { messages, currentId } = defineProps<{ messages: MessageSummaryDto[]; currentId: number }>();
const emit = defineEmits<{ open: [message: MessageSummaryDto] }>();

const now = useNow();
const isExpanded = ref(false);

/** 收起时只看最近几封，并保证当前这封一定在里面 */
const visibleMessages = computed(() => {
  if (isExpanded.value || messages.length <= MAX_COLLAPSED_COUNT) {
    return messages;
  }
  const recentMessages = messages.slice(-MAX_COLLAPSED_COUNT);
  return recentMessages.some(({ id }) => id === currentId)
    ? recentMessages
    : [...messages.filter(({ id }) => id === currentId), ...recentMessages.slice(1)];
});
const hiddenCount = computed(() => messages.length - visibleMessages.value.length);
</script>

<template>
  <section class="thread" aria-label="往来邮件">
    <h2>往来邮件 <span>{{ messages.length }} 封</span></h2>
    <button v-if="hiddenCount > 0" class="show-all" type="button" @click="isExpanded = true"><BaseIcon name="caret-down" :size="12" />显示更早的 {{ hiddenCount }} 封</button>
    <ol>
      <li v-for="(message, index) in visibleMessages" :key="message.id" :class="{ 'is-current': message.id === currentId }" :style="{ '--order': index }">
        <button type="button" :class="{ 'is-unread': !message.isRead }" :aria-current="message.id === currentId" @click="emit('open', message)">
          <SenderSeal :name="message.from?.name ?? ''" :address="message.from?.address ?? ''" :size="28" />
          <span class="name truncate">{{ message.from ? getShortName(message.from) : '未知发件人' }}</span>
          <span class="snippet truncate">{{ message.snippet || message.subject }}</span>
          <time :title="formatFullTime(message.receivedAt)">{{ formatListTime(message.receivedAt, now) }}</time>
        </button>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.thread {
  display: grid;
  gap: 4px;
  padding-top: 22px;
  border-top: 1px solid var(--line-soft);
}

h2 {
  margin-bottom: 6px;
  font: 850 17px/1.4 var(--font-display);
}

h2 span {
  margin-left: 4px;
  color: var(--text-tertiary);
  font: 600 14px/1 var(--font-postal);
}

.show-all {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--radius-small);
  color: var(--text-tertiary);
  font-size: 13px;
}

.show-all:hover {
  background: var(--surface-hover);
}

/* 画成一条航线：每封信是一个经停点，正在读的这封是当前位置 */
ol {
  display: grid;
}

li {
  position: relative;
  padding-left: 24px;
  animation: stop-appear 380ms calc(120ms + var(--order) * 50ms) var(--ease-out) both;
}

li::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 6px;
  width: 2px;
  background: var(--line);
  content: '';
}

li:first-child::before {
  top: 50%;
}

li:last-child::before {
  bottom: 50%;
}

li::after {
  position: absolute;
  top: calc(50% - 6px);
  left: 1px;
  width: 12px;
  height: 12px;
  border: 2.5px solid var(--text-tertiary);
  border-radius: 50%;
  background: var(--surface-paper);
  content: '';
}

li.is-current::after {
  border-color: var(--signal);
  background: var(--signal);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--signal) 22%, transparent);
}

@keyframes stop-appear {
  from {
    opacity: 0;
    transform: translateX(-14px);
  }
}

li button {
  display: grid;
  grid-template-columns: 28px 96px minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  width: 100%;
  height: 42px;
  padding: 0 10px;
  border-radius: var(--radius-medium);
  color: var(--text-secondary);
  font-size: 13.5px;
}

li button:hover {
  background: var(--surface-hover);
}

.is-current button {
  background: var(--surface-sunken);
}

.is-unread .name {
  color: var(--signal-text);
  font-weight: 650;
}

.snippet,
time {
  color: var(--text-tertiary);
  font-size: 13px;
}

time {
  font-size: 12px;
}
</style>

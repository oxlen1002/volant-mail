<script setup lang="ts">
import type { DraftDto } from '@volant/shared/contracts';
import { getShortName } from '@volant/shared/mail-address';
import { computed } from 'vue';
import type { IconName } from '../../constants/icons.ts';
import { formatListTime } from '../../utils/date-format.ts';
import { describeDeliveryDelay } from '../../utils/delivery-failure.ts';
import BaseIcon from '../base/BaseIcon.vue';

/** 保存在本机、尚未寄出的邮件：草稿、等待网络与寄送失败都在这里 */
const { draft } = defineProps<{ draft: DraftDto; now: number; isActive: boolean }>();
const emit = defineEmits<{ open: []; retry: []; remove: [] }>();

const recipientLabel = computed(() => {
  const recipients = [...draft.to, ...draft.cc, ...draft.bcc];
  return recipients.length > 0 ? recipients.map(getShortName).join('、') : '（未填写收件人）';
});

const state = computed<{ icon: IconName; label: string; tone: string }>(() => {
  switch (draft.status) {
    case 'failed':
      return { icon: 'warning', label: draft.failure?.message ?? '没有寄出', tone: 'is-danger' };
    case 'queued':
      return draft.failure
        ? { icon: 'wifi-slash', label: describeDeliveryDelay(draft.failure), tone: 'is-waiting' }
        : { icon: 'paper-plane-tilt', label: '即将寄出', tone: 'is-waiting' };
    case 'sending':
      return { icon: 'paper-plane-tilt', label: '正在寄出', tone: 'is-waiting' };
    case 'editing':
      return { icon: 'pencil-simple', label: '草稿', tone: '' };
  }
  return { icon: 'pencil-simple', label: '草稿', tone: '' };
});
const isEditable = computed(() => draft.status === 'editing' || draft.status === 'failed');
</script>

<template>
  <div class="draft-row" :class="[state.tone, { 'is-active': isActive }]" role="option" :aria-selected="isActive" @click="emit('open')">
    <span class="state-icon"><BaseIcon :name="state.icon" :size="18" /></span>
    <div class="content">
      <div class="line">
        <span class="recipients truncate">{{ recipientLabel }}</span>
        <time>{{ formatListTime(draft.updatedAt, now) }}</time>
      </div>
      <div class="subject truncate">{{ draft.subject || '（无主题）' }}</div>
      <div class="state truncate" :title="draft.failure?.detail ?? undefined">{{ state.label }}</div>
    </div>
    <div class="actions" @click.stop>
      <button v-if="draft.status === 'failed'" v-tooltip="'重新寄出'" type="button" aria-label="重新寄出" @click="emit('retry')">
        <BaseIcon name="arrows-clockwise" :size="16" />
      </button>
      <button v-if="isEditable" v-tooltip="'删除草稿'" type="button" aria-label="删除草稿" @click="emit('remove')">
        <BaseIcon name="trash" :size="16" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.draft-row {
  position: relative;
  display: flex;
  gap: 12px;
  height: 100%;
  margin: 0 10px;
  padding: 12px 14px 0 16px;
  border-radius: var(--radius-large);
  cursor: default;
}

.draft-row:hover {
  background: var(--surface-hover);
}

.is-active {
  background: var(--accent-wash);
}

.state-icon {
  display: grid;
  flex: none;
  width: 42px;
  height: 42px;
  place-items: center;
  border: 2px dashed var(--line);
  border-radius: var(--radius-medium);
  color: var(--text-tertiary);
}

.content {
  flex: 1;
  min-width: 0;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.recipients {
  flex: 1;
  font-size: 14.5px;
}

time {
  color: var(--text-tertiary);
  font: 600 13px/1 var(--font-postal);
}

.subject {
  color: var(--text-secondary);
}

.state {
  color: var(--text-tertiary);
  font-size: 12.5px;
}

.is-danger .state-icon {
  border-style: solid;
  border-color: transparent;
  background: var(--danger-wash);
  color: var(--danger);
}

.is-danger .state {
  color: var(--danger);
}

.is-waiting .state-icon {
  border-color: var(--accent);
  color: var(--accent);
}

.is-waiting .state {
  color: var(--accent);
}

.actions {
  position: absolute;
  top: 7px;
  right: 10px;
  display: none;
  gap: 1px;
  padding: 2px;
  border-radius: var(--radius-medium);
  background: var(--surface-raised);
  box-shadow: var(--shadow-paper);
}

.draft-row:hover .actions:not(:empty) {
  display: flex;
}

.actions button {
  display: grid;
  width: 28px;
  height: 26px;
  place-items: center;
  border-radius: var(--radius-small);
  color: var(--text-secondary);
}

.actions button:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}
</style>

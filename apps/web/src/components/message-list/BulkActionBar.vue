<script setup lang="ts">
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { useMessageActions } from '../../composables/use-message-actions.ts';
import { useMailboxStore } from '../../stores/mailbox-store.ts';
import BaseIconButton from '../base/BaseIconButton.vue';
import MoveTargetMenu from './MoveTargetMenu.vue';

const { messages } = defineProps<{ messages: MessageSummaryDto[] }>();

const mailbox = useMailboxStore();
const actions = useMessageActions();

const messageIds = computed(() => messages.map(({ id }) => id));
const hasUnread = computed(() => messages.some(({ isRead }) => !isRead));
const areAllStarred = computed(() => messages.every(({ isStarred }) => isStarred));

function toggleRead(): void {
  void actions.setRead(messageIds.value, hasUnread.value);
}

function archive(): void {
  void actions.moveToRole(messageIds.value, 'archive');
}
</script>

<template>
  <div class="bulk-bar" role="toolbar" aria-label="批量操作">
    <BaseIconButton icon="x" label="取消多选" shortcut="Esc" @click="mailbox.clearChecked()" />
    <span class="count">已选 {{ messages.length }} 封</span>
    <BaseIconButton
      :icon="hasUnread ? 'envelope-open' : 'envelope-simple'"
      :label="hasUnread ? '标为已读' : '标为未读'"
      @click="toggleRead"
    />
    <BaseIconButton
      :icon="areAllStarred ? 'star-fill' : 'star'"
      :label="areAllStarred ? '取消星标' : '加星标'"
      @click="actions.setStarred(messageIds, !areAllStarred)"
    />
    <BaseIconButton icon="archive" label="归档" shortcut="E" @click="archive" />
    <MoveTargetMenu :messages="messages" placement="bottom-end" />
    <BaseIconButton icon="trash" label="删除" shortcut="Delete" @click="actions.remove(messages)" />
  </div>
</template>

<style scoped>
.bulk-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 84px;
  padding: 0 14px 0 16px;
  animation: bar-slide-in var(--duration-normal) var(--ease-out);
}

@keyframes bar-slide-in {
  from {
    opacity: 0;
    transform: translateY(-14px);
  }
}

.count {
  flex: 1;
  padding-left: 6px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>

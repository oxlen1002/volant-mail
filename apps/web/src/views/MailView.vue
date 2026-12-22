<script setup lang="ts">
import type { MessageView } from '@volant/shared/contracts';
import { computed, useTemplateRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import MessageListPane from '../components/message-list/MessageListPane.vue';
import ReaderPane from '../components/reader/ReaderPane.vue';
import { useAiActions } from '../composables/use-ai-actions.ts';
import { useLayout } from '../composables/use-layout.ts';
import { useMessageActions } from '../composables/use-message-actions.ts';
import { usePaneWidth } from '../composables/use-pane-width.ts';
import { useShortcuts } from '../composables/use-shortcuts.ts';
import type { UnifiedScope } from '../constants/mail-views.ts';
import { useComposerStore } from '../stores/composer-store.ts';
import { useMailboxStore } from '../stores/mailbox-store.ts';
import { useReaderStore } from '../stores/reader-store.ts';

const KEYBOARD_RESIZE_STEP = 24;

const route = useRoute();
const mailbox = useMailboxStore();
const reader = useReaderStore();
const composer = useComposerStore();
const actions = useMessageActions();
const { toggleSummary, toggleTranslation } = useAiActions();
const { isSingleColumn } = useLayout();
const { width: listWidth, startResizing, resizeBy, reset } = usePaneWidth({
  storageKey: 'volant-list-width',
  defaultWidth: 392,
  minWidth: 300,
  maxWidth: 560,
});

const listPane = useTemplateRef('listPane');

const requestedView = computed<MessageView | null>(() => {
  if (route.name === 'folder') {
    return { scope: 'folder', folderId: Number(route.params.folderId) };
  }
  if (route.name === 'mail') {
    const accountId = route.query.account;
    return { scope: route.params.scope as UnifiedScope, ...(typeof accountId === 'string' && { accountId }) };
  }
  return null;
});

watch(
  () => JSON.stringify(requestedView.value),
  async () => {
    if (!requestedView.value) {
      return;
    }
    reader.close();
    const refreshing = mailbox.openView(requestedView.value);
    openRequestedMessage();
    await refreshing;
  },
  { immediate: true },
);

/** 点击通知进来时直接展示那封信 */
function openRequestedMessage(): void {
  const message = mailbox.requestedMessage;
  if (message) {
    mailbox.requestOpen(null);
    actions.open(message);
  }
}
watch(() => mailbox.requestedMessage, openRequestedMessage);

// ---------- 快捷键 ----------

/** 多选时作用于勾选的邮件，否则作用于正在阅读的那一封 */
function listTargets() {
  const checkedMessages = mailbox.messages.filter(({ id }) => mailbox.checkedIds.has(id));
  if (checkedMessages.length > 0) {
    return checkedMessages;
  }
  const currentMessage = reader.summary ?? mailbox.selectedMessage;
  return currentMessage ? [currentMessage] : [];
}

function toggleStar(): void {
  const targets = listTargets();
  void actions.setStarred(targets.map(({ id }) => id), targets.some(({ isStarred }) => !isStarred));
}

function toggleRead(): void {
  const targets = listTargets();
  void actions.setRead(targets.map(({ id }) => id), targets.some(({ isRead }) => !isRead));
}

function respond(mode: 'reply' | 'reply-all' | 'forward'): void {
  if (reader.summary) {
    void composer.openFromMessage(reader.summary, mode);
  }
}

function removeTargets(): void {
  void actions.remove(listTargets());
}

function handleEscape(): void {
  if (mailbox.checkedIds.size > 0) {
    mailbox.clearChecked();
  } else if (isSingleColumn.value && reader.summary) {
    mailbox.select(null);
    reader.close();
  }
}

const openNext = (): void => actions.openAdjacent(1);
const openPrevious = (): void => actions.openAdjacent(-1);

useShortcuts({
  j: openNext,
  ArrowDown: openNext,
  k: openPrevious,
  ArrowUp: openPrevious,
  e: () => void actions.moveToRole(listTargets().map(({ id }) => id), 'archive'),
  '#': removeTargets,
  Delete: removeTargets,
  s: toggleStar,
  u: toggleRead,
  x: () => mailbox.selectedId !== null && mailbox.toggleChecked(mailbox.selectedId),
  r: () => respond('reply'),
  a: () => respond('reply-all'),
  f: () => respond('forward'),
  m: toggleSummary,
  t: toggleTranslation,
  'mod+a': () => mailbox.checkAll(),
  '/': () => listPane.value?.focusSearch(),
  Escape: handleEscape,
});
</script>

<template>
  <div class="mail-view" :class="{ 'is-single-column': isSingleColumn }">
    <MessageListPane v-show="!isSingleColumn || !reader.summary" ref="listPane" class="list" :style="isSingleColumn ? undefined : { width: `${listWidth}px` }" />
    <div
      v-if="!isSingleColumn"
      class="resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="调整列表宽度"
      tabindex="0"
      :aria-valuenow="Math.round(listWidth)"
      :style="{ left: `${listWidth}px` }"
      @pointerdown.prevent="startResizing"
      @dblclick="reset"
      @keydown.left.stop.prevent="resizeBy(-KEYBOARD_RESIZE_STEP)"
      @keydown.right.stop.prevent="resizeBy(KEYBOARD_RESIZE_STEP)"
    />
    <ReaderPane v-show="!isSingleColumn || reader.summary" class="reader" />
  </div>
</template>

<style scoped>
.mail-view {
  position: relative;
  display: flex;
  height: 100%;
}

.list {
  flex: none;
}

.reader {
  flex: 1;
}

.is-single-column .list {
  flex: 1;
}

.resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 3;
  width: 9px;
  margin-left: -5px;
  cursor: col-resize;
  touch-action: none;
}

.resizer::after {
  position: absolute;
  inset: 0 4px;
  background: transparent;
  content: '';
  transition: background-color var(--duration-normal);
}

.resizer:hover::after,
.resizer:active::after,
.resizer:focus-visible::after {
  background: color-mix(in srgb, var(--accent) 45%, transparent);
}

.resizer:focus-visible {
  box-shadow: none;
}
</style>

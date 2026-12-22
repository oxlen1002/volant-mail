<script setup lang="ts">
import type { AccountDto, DraftDto, MessageSummaryDto } from '@volant/shared/contracts';
import { useVirtualizer } from '@tanstack/vue-virtual';
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import { messageApi } from '../../api/message-api.ts';
import { describeFailure } from '../../api/http-client.ts';
import { draftApi } from '../../api/draft-api.ts';
import { useLayout } from '../../composables/use-layout.ts';
import { useListMotion } from '../../composables/use-list-motion.ts';
import { useMessageActions } from '../../composables/use-message-actions.ts';
import { useNow } from '../../composables/use-now.ts';
import { useSidebarDrawer } from '../../composables/use-sidebar-drawer.ts';
import { getFolderLabel, getMailView, MESSAGE_FILTER_OPTIONS } from '../../constants/mail-views.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useComposerStore } from '../../stores/composer-store.ts';
import { useDraftStore } from '../../stores/draft-store.ts';
import { useFolderStore } from '../../stores/folder-store.ts';
import { useMailboxStore } from '../../stores/mailbox-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { getDateGroup } from '../../utils/date-format.ts';
import { extractKeywords } from '../../utils/text-highlight.ts';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import BaseScrollArea from '../base/BaseScrollArea.vue';
import BaseSegmentedControl from '../base/BaseSegmentedControl.vue';
import RollingNumber from '../motion/RollingNumber.vue';
import BulkActionBar from './BulkActionBar.vue';
import ListEmptyState from './ListEmptyState.vue';
import ListFooter from './ListFooter.vue';
import ListNotices from './ListNotices.vue';
import ListSearchBox from './ListSearchBox.vue';
import ListSkeleton from './ListSkeleton.vue';
import LocalDraftRow from './LocalDraftRow.vue';
import MessageRow from './MessageRow.vue';

type ListItem =
  | { kind: 'group'; key: string; label: string }
  | { kind: 'message'; key: number; message: MessageSummaryDto }
  | { kind: 'draft'; key: string; draft: DraftDto }
  | { kind: 'footer'; key: 'footer' };

const GROUP_HEIGHT = 38;
const DRAFT_HEIGHT = 90;
const FOOTER_HEIGHT = 76;
const ROW_HEIGHTS = { comfortable: 94, compact: 62 } as const;
/** 距离底部还有这么多行时开始取下一页，正常滚动时不会看到等待 */
const PRELOAD_ROW_COUNT = 12;

const mailbox = useMailboxStore();
const accounts = useAccountStore();
const composer = useComposerStore();
const drafts = useDraftStore();
const folders = useFolderStore();
const preferences = usePreferenceStore();
const toasts = useToastStore();
const actions = useMessageActions();
const now = useNow();
const { isSingleColumn } = useLayout();
const { isDrawerOpen } = useSidebarDrawer();

const scrollArea = useTemplateRef('scrollArea');
const searchBox = useTemplateRef('searchBox');

const isCompact = computed(() => preferences.preferences.density === 'compact');
const keywords = computed(() => extractKeywords(mailbox.search));
const checkedMessages = computed(() => mailbox.messages.filter(({ id }) => mailbox.checkedIds.has(id)));
const isChecking = computed(() => checkedMessages.value.length > 0);
const viewedAccount = computed(() => accounts.accountById.get(mailbox.view.accountId ?? '') ?? null);
const viewedFolder = computed(() => folders.folderById.get(mailbox.view.folderId ?? 0) ?? null);

const title = computed(() => {
  if (mailbox.view.scope === 'folder') {
    return viewedFolder.value ? getFolderLabel(viewedFolder.value) : '文件夹';
  }
  return getMailView(mailbox.view.scope).label;
});
/** 单个账户或文件夹的视图里，标题下方注明属于哪个邮箱 */
const subtitle = computed(() => viewedAccount.value?.email ?? accounts.accountById.get(viewedFolder.value?.accountId ?? '')?.email ?? '');
/** 标题旁的未读数量；聚合视图里只有收件箱需要提醒 */
const unreadCount = computed(() => {
  if (viewedFolder.value) {
    return viewedFolder.value.role === 'junk' || viewedFolder.value.role === 'trash' ? 0 : viewedFolder.value.unreadCount;
  }
  if (mailbox.view.scope !== 'inbox') {
    return 0;
  }
  return viewedAccount.value ? (folders.findRoleFolder(viewedAccount.value.id, 'inbox')?.unreadCount ?? 0) : folders.inboxUnreadCount;
});
const shouldShowAccountStamp = computed(() => accounts.hasMultipleAccounts && subtitle.value === '');

const emptyState = computed(() => {
  if (mailbox.isSearching) {
    return { title: '没有找到相关邮件', hint: '本机缓存里没有匹配的内容，可以到服务器上再找找' };
  }
  if (mailbox.filter !== 'all') {
    return { title: '没有符合条件的邮件', hint: '换个筛选条件试试' };
  }
  if (mailbox.view.scope === 'folder') {
    return { title: '这个文件夹是空的', hint: '移动过来的邮件会出现在这里' };
  }
  const { emptyTitle, emptyHint } = getMailView(mailbox.view.scope);
  return { title: emptyTitle, hint: emptyHint };
});

const localDrafts = computed(() => (mailbox.view.scope === 'drafts' && !mailbox.isSearching ? drafts.drafts : []));
/** 服务器草稿接着写时会在本机存一份，寄出后才删除原稿；此时只显示正在写的这一份 */
const supersededMessageIds = computed(() => new Set(localDrafts.value.filter(({ mode }) => mode === 'edit').map(({ sourceMessageId }) => sourceMessageId)));

const items = computed<ListItem[]>(() => {
  const list: ListItem[] = [];
  if (localDrafts.value.length > 0) {
    list.push({ kind: 'group', key: 'local-drafts', label: '保存在本机' });
    list.push(...localDrafts.value.map((draft): ListItem => ({ kind: 'draft', key: draft.id, draft })));
  }
  let currentGroupKey = '';
  for (const message of mailbox.messages) {
    if (supersededMessageIds.value.has(message.id)) {
      continue;
    }
    const group = getDateGroup(message.receivedAt, now.value);
    if (group.key !== currentGroupKey) {
      currentGroupKey = group.key;
      list.push({ kind: 'group', ...group });
    }
    list.push({ kind: 'message', key: message.id, message });
  }
  if (list.length > 0) {
    list.push({ kind: 'footer', key: 'footer' });
  }
  return list;
});

function measureItem(index: number): number {
  switch (items.value[index]?.kind) {
    case 'group':
      return GROUP_HEIGHT;
    case 'draft':
      return DRAFT_HEIGHT;
    case 'footer':
      return FOOTER_HEIGHT;
    default:
      return ROW_HEIGHTS[preferences.preferences.density];
  }
}

const virtualizer = useVirtualizer(
  computed(() => ({
    count: items.value.length,
    getScrollElement: () => scrollArea.value?.viewport ?? null,
    estimateSize: measureItem,
    getItemKey: (index: number) => items.value[index]?.key ?? index,
    overscan: 6,
  })),
);
const virtualItems = computed(() =>
  virtualizer.value.getVirtualItems().flatMap((virtualItem) => {
    const item = items.value[virtualItem.index];
    return item ? [{ item, start: virtualItem.start, size: virtualItem.size }] : [];
  }),
);

// ---------- 动画 ----------

const viewKey = computed(() => JSON.stringify([mailbox.view, mailbox.filter]));
const { isEntering, arrivedIds, departingRows, finishDeparture } = useListMotion({
  viewKey,
  getPlacedMessages: () => virtualItems.value.flatMap(({ item, start, size }) => (item.kind === 'message' ? [{ message: item.message, start, size }] : [])),
});

/** 选中的底块在各行之间滑动；选中的邮件滚出屏幕后位置依然准确 */
const selectionBox = computed(() => {
  const index = items.value.findIndex((item) => item.kind === 'message' && item.key === mailbox.selectedId);
  const measurement = index < 0 ? undefined : virtualizer.value.measurementsCache[index];
  return measurement ? { start: measurement.start, size: measurement.size } : null;
});

function getStampAccount(message: MessageSummaryDto): AccountDto | null {
  return shouldShowAccountStamp.value ? (accounts.accountById.get(message.accountId) ?? null) : null;
}

function handleToggleCheck(message: MessageSummaryDto, event: MouseEvent): void {
  if (event.shiftKey) {
    mailbox.checkRange(message.id);
  } else {
    mailbox.toggleChecked(message.id);
  }
}

function openMessage(message: MessageSummaryDto): void {
  // 服务器草稿箱里的邮件点开就是继续写
  if (message.folderRole === 'drafts') {
    void composer.openFromMessage(message, 'edit');
  } else {
    actions.open(message);
  }
}

async function markAllRead(): Promise<void> {
  mailbox.applyFlags(mailbox.messages.map(({ id }) => id), { isRead: true });
  try {
    await messageApi.markAllRead(mailbox.view);
  } catch (error) {
    toasts.danger(describeFailure(error).message);
    await mailbox.reload();
  }
}

async function retryDraft(draft: DraftDto): Promise<void> {
  try {
    drafts.upsert(await draftApi.send(draft.id));
  } catch (error) {
    toasts.danger(describeFailure(error).message);
  }
}

// ---------- 滚动 ----------

watch(virtualItems, (visibleItems) => {
  const isNearEnd = visibleItems.length > 0 && (virtualizer.value.getVirtualItems().at(-1)?.index ?? 0) >= items.value.length - PRELOAD_ROW_COUNT;
  if (isNearEnd) {
    void mailbox.loadMore();
  }
});

watch(
  () => [mailbox.view, mailbox.filter, mailbox.search],
  () => scrollArea.value?.viewport?.scrollTo({ top: 0 }),
);

// 行高变化后需要重新计算所有位置
watch(isCompact, () => virtualizer.value.measure());

/** 用键盘切换邮件时保证当前行可见 */
watch(
  () => mailbox.selectedId,
  async (selectedId) => {
    await nextTick();
    const index = items.value.findIndex((item) => item.kind === 'message' && item.key === selectedId);
    if (index >= 0) {
      virtualizer.value.scrollToIndex(index, { align: 'auto' });
    }
  },
);

defineExpose({ focusSearch: () => searchBox.value?.focus() });
</script>

<template>
  <section class="list-pane" :aria-label="title">
    <BulkActionBar v-if="isChecking" :messages="checkedMessages" />
    <header v-else class="header">
      <BaseIconButton v-if="isSingleColumn" icon="sidebar-simple" label="打开侧栏" @click="isDrawerOpen = true" />
      <div class="heading">
        <div class="title-window">
          <Transition name="title">
            <h1 :key="title + subtitle" class="truncate">{{ title }}</h1>
          </Transition>
        </div>
        <p class="truncate">
          <span v-if="unreadCount > 0" class="unread"><RollingNumber :value="unreadCount" /> 封未读</span>
          <span v-if="subtitle" class="owner">{{ subtitle }}</span>
          <span v-if="unreadCount === 0 && !subtitle">{{ accounts.accounts.length }} 个邮箱</span>
        </p>
      </div>
      <BaseIconButton icon="arrows-clockwise" label="刷新" :is-loading="mailbox.isRefreshing" @click="mailbox.refresh()" />
      <BaseMenu label="列表选项" placement="bottom-end">
        <template #trigger="{ toggle, isOpen }">
          <BaseIconButton icon="dots-three" label="更多" :is-active="isOpen" @click="toggle" />
        </template>
        <BaseMenuItem icon="envelope-open" @click="markAllRead">全部标为已读</BaseMenuItem>
        <BaseMenuItem icon="check-circle" @click="mailbox.checkAll()">选择列表中的邮件</BaseMenuItem>
        <BaseMenuItem icon="rows" :is-checked="!isCompact" @click="preferences.update({ density: 'comfortable' })">舒展显示</BaseMenuItem>
        <BaseMenuItem icon="list" :is-checked="isCompact" @click="preferences.update({ density: 'compact' })">紧凑显示</BaseMenuItem>
      </BaseMenu>
    </header>

    <div class="tools">
      <ListSearchBox ref="searchBox" />
      <BaseSegmentedControl class="filters" is-plain label="筛选" :options="MESSAGE_FILTER_OPTIONS" :model-value="mailbox.filter" @update:model-value="mailbox.setFilter($event)" />
    </div>
    <ListNotices />

    <ListSkeleton v-if="mailbox.isLoading && mailbox.messages.length === 0" :is-compact="isCompact" />
    <ListEmptyState v-else-if="mailbox.failure" title="没能读取邮件列表" :hint="mailbox.failure.message" />
    <BaseScrollArea v-else ref="scrollArea" class="list">
      <ListEmptyState v-if="items.length === 0" :title="emptyState.title" :hint="emptyState.hint">
        <ListFooter />
      </ListEmptyState>
      <div v-else :key="viewKey" class="canvas" role="listbox" :aria-label="title" :style="{ height: `${virtualizer.getTotalSize()}px` }">
        <Transition name="selection">
          <div v-if="selectionBox" class="selection" :style="{ height: `${selectionBox.size}px`, transform: `translateY(${selectionBox.start}px)` }" aria-hidden="true" />
        </Transition>
        <div v-for="({ item, start, size }, order) in virtualItems" :key="item.key" class="slot" :style="{ height: `${size}px`, transform: `translateY(${start}px)`, '--order': order }">
          <h2 v-if="item.kind === 'group'" class="group" :class="{ 'is-entering': isEntering }">{{ item.label }}</h2>
          <MessageRow
            v-else-if="item.kind === 'message'"
            :class="{ 'is-entering': isEntering, 'is-arriving': arrivedIds.has(item.message.id) }"
            :message="item.message"
            :account="getStampAccount(item.message)"
            :now="now"
            :keywords="keywords"
            :is-selected="item.key === mailbox.selectedId"
            :is-checked="mailbox.checkedIds.has(item.message.id)"
            :is-checking="isChecking"
            :is-compact="isCompact"
            @open="openMessage(item.message)"
            @toggle-check="handleToggleCheck(item.message, $event)"
            @toggle-star="actions.setStarred([item.message.id], !item.message.isStarred)"
            @toggle-read="actions.setRead([item.message.id], !item.message.isRead)"
            @archive="actions.moveToRole([item.message.id], 'archive')"
            @remove="actions.remove([item.message])"
          />
          <LocalDraftRow
            v-else-if="item.kind === 'draft'"
            :class="{ 'is-entering': isEntering }"
            :draft="item.draft"
            :now="now"
            :is-active="composer.draftId === item.draft.id"
            @open="composer.openDraft(item.draft)"
            @retry="retryDraft(item.draft)"
            @remove="composer.discard(item.draft.id)"
          />
          <ListFooter v-else />
        </div>
        <!-- 已经移走的邮件留一个影子飞出去，下面的行同时补上来 -->
        <div
          v-for="row in departingRows"
          :key="row.key"
          class="slot is-departing"
          :style="{ height: `${row.size}px`, transform: `translateY(${row.start}px)`, '--order': row.order }"
          aria-hidden="true"
          inert
        >
          <MessageRow
            :class="`is-departing-${row.style}`"
            :message="row.message"
            :account="getStampAccount(row.message)"
            :now="now"
            :keywords="[]"
            :is-selected="false"
            :is-checked="false"
            :is-checking="false"
            :is-compact="isCompact"
            @animationend.self="finishDeparture(row.key)"
          />
        </div>
      </div>
    </BaseScrollArea>
  </section>
</template>

<style scoped>
.list-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  background: var(--surface-canvas);
  transition: background-color var(--duration-slow);
}

.header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 84px;
  padding: 0 14px 0 22px;
}

.heading {
  flex: 1;
  min-width: 0;
}

/* 旧标题向上退场，新标题从下方顶上来 */
.title-window {
  position: relative;
  height: 40px;
  overflow: hidden;
}

h1 {
  position: absolute;
  inset: 0;
  font: 900 30px/40px var(--font-display);
  letter-spacing: 0.01em;
}

.title-enter-active,
.title-leave-active {
  transition:
    transform var(--duration-slow) var(--ease-out),
    opacity var(--duration-normal);
}

.title-enter-from {
  opacity: 0;
  transform: translateY(100%);
}

.title-leave-to {
  opacity: 0;
  transform: translateY(-100%);
}

.heading p {
  display: flex;
  gap: 10px;
  color: var(--text-tertiary);
  font-size: 12.5px;
}

.unread {
  display: inline-flex;
  flex: none;
  align-items: baseline;
  gap: 4px;
  color: var(--signal-text);
  font-weight: 650;
}

.unread .rolling-number {
  font: 700 14px/1 var(--font-postal);
}

.owner {
  overflow: hidden;
  text-overflow: ellipsis;
}

.tools {
  display: grid;
  flex: none;
  gap: 12px;
  padding: 0 16px 10px 22px;
}

.filters {
  justify-self: start;
}

.list {
  flex: 1;
}

.canvas {
  position: relative;
}

.slot {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  transition: transform 420ms var(--ease-glide);
}

.selection {
  position: absolute;
  top: 0;
  right: 10px;
  left: 10px;
  border-radius: var(--radius-large);
  background: var(--surface-selection);
  box-shadow: 0 10px 26px color-mix(in srgb, var(--livery-body) 34%, transparent);
  transition:
    transform 420ms var(--ease-glide),
    height var(--duration-normal) var(--ease-out),
    opacity var(--duration-normal),
    scale var(--duration-normal) var(--ease-out),
    background-color var(--duration-slow);
}

.selection-enter-from,
.selection-leave-to {
  opacity: 0;
  scale: 0.96;
}

.group {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  height: 100%;
  padding: 0 24px 8px;
  color: var(--text-tertiary);
  font-size: 12.5px;
  font-weight: 700;
}

.group::after {
  flex: 1;
  height: 1px;
  margin-bottom: 8px;
  background: var(--line-soft);
  content: '';
}

.is-entering {
  animation: row-enter 460ms calc(var(--order) * 26ms) var(--ease-out) both;
}

.is-arriving {
  animation: row-arrive var(--duration-spring) var(--ease-spring) both;
}

.is-departing {
  z-index: 2;
}

.is-departing-fly {
  animation: row-fly-away 380ms calc(var(--order) * 22ms) cubic-bezier(0.5, 0, 0.75, 0) both;
}

.is-departing-drop {
  transform-origin: 18% 100%;
  animation: row-drop-away 420ms calc(var(--order) * 22ms) cubic-bezier(0.5, 0, 0.8, 0.4) both;
}

@keyframes row-enter {
  from {
    opacity: 0;
    transform: translateY(26px);
  }
}

@keyframes row-arrive {
  from {
    opacity: 0;
    transform: translateY(-64px) rotate(-2.4deg);
  }
}

/* 归档与移动：向右上方飞走 */
@keyframes row-fly-away {
  20% {
    opacity: 1;
    transform: translateX(-10px) rotate(0.6deg);
  }

  to {
    opacity: 0;
    transform: translate(88%, -46px) rotate(-7deg);
  }
}

/* 删除：失去支撑，歪着掉下去 */
@keyframes row-drop-away {
  30% {
    opacity: 1;
    transform: rotate(3.5deg);
  }

  to {
    opacity: 0;
    transform: translateY(120px) rotate(11deg) scale(0.86);
  }
}
</style>

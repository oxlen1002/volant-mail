import type { MessageFilter, MessageSummaryDto, MessageView } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { describeFailure, isAbortError, type DisplayFailure } from '../api/http-client.ts';
import { messageApi } from '../api/message-api.ts';
import { createCoalescer } from '../utils/schedule.ts';

const PAGE_SIZE = 50;
/** 单次请求的上限，与服务端一致 */
const MAX_PAGE_SIZE = 100;
const RELOAD_DELAY_MS = 200;

export type MessageFlags = Partial<Pick<MessageSummaryDto, 'isRead' | 'isStarred'>>;

export type RemoteSearchStatus = 'idle' | 'searching' | 'done' | 'failed';

/** 邮件离开列表的样子：fly 飞往别的文件夹，drop 丢进已删除 */
export type DepartureStyle = 'fly' | 'drop';

export interface Departure {
  messageIds: ReadonlySet<number>;
  style: DepartureStyle;
}

function isNewer(left: MessageSummaryDto, right: MessageSummaryDto): number {
  return right.receivedAt - left.receivedAt || right.id - left.id;
}

function isSameView(left: MessageView, right: MessageView): boolean {
  return left.scope === right.scope && left.folderId === right.folderId && left.accountId === right.accountId;
}

/** 当前列表：视图、筛选、搜索、分页与多选 */
export const useMailboxStore = defineStore('mailbox', () => {
  const view = shallowRef<MessageView>({ scope: 'inbox' });
  const filter = ref<MessageFilter>('all');
  const search = ref('');
  const messages = shallowRef<MessageSummaryDto[]>([]);
  const nextCursor = ref<string | null>(null);
  const hasOlderOnServer = ref(false);
  const isLoading = ref(true);
  const isLoadingMore = ref(false);
  const isRefreshing = ref(false);
  const failure = shallowRef<DisplayFailure | null>(null);
  const refreshFailure = shallowRef<DisplayFailure | null>(null);
  const remoteSearchStatus = ref<RemoteSearchStatus>('idle');
  const remoteSearchFailure = shallowRef<DisplayFailure | null>(null);

  const selectedId = ref<number | null>(null);
  /** 从通知或命令面板要求打开的邮件；目标视图就绪后由邮件界面取走 */
  const requestedMessage = shallowRef<MessageSummaryDto | null>(null);
  const checkedIds = shallowRef<ReadonlySet<number>>(new Set());
  /** 最近一次离开列表的邮件；在数据移除之前写入，列表据此播放离场动画 */
  const departure = shallowRef<Departure | null>(null);
  let checkAnchorId: number | null = null;

  /** 每次切换视图、筛选或搜索都递增，用来丢弃迟到的响应 */
  let queryVersion = 0;
  let abortController = new AbortController();
  /** 在“未读”“星标”里处理过的邮件暂时留在原位，避免列表在眼前跳动 */
  const retainedMessages = new Map<number, MessageSummaryDto>();
  /** 服务器搜索命中的结果，本地索引里可能还没有它们的正文 */
  let remoteMatches: MessageSummaryDto[] = [];

  const messageById = computed(() => new Map(messages.value.map((message) => [message.id, message])));
  const selectedMessage = computed(() => messageById.value.get(selectedId.value ?? -1) ?? null);
  const isSearching = computed(() => search.value.trim() !== '');
  /** 这些视图的内容由条件筛出，向服务器要更早的邮件不一定有结果，因此不自动触发 */
  const isConditionalView = computed(
    () => isSearching.value || filter.value !== 'all' || view.value.scope === 'unread' || view.value.scope === 'starred',
  );

  // ---------- 加载 ----------

  function mergeExtras(loadedMessages: MessageSummaryDto[], isComplete: boolean): MessageSummaryDto[] {
    const loadedIds = new Set(loadedMessages.map(({ id }) => id));
    const oldestLoaded = loadedMessages.at(-1);
    const extras = [...retainedMessages.values(), ...remoteMatches].filter((message) => {
      // 还没翻到那一页时先不插入，否则会打乱后续分页的顺序
      const isWithinRange = isComplete || !oldestLoaded || isNewer(message, oldestLoaded) <= 0;
      return !loadedIds.has(message.id) && isWithinRange;
    });
    const uniqueExtras = [...new Map(extras.map((message) => [message.id, message])).values()];
    return uniqueExtras.length > 0 ? [...loadedMessages, ...uniqueExtras].sort(isNewer) : loadedMessages;
  }

  async function fetchPages(targetCount: number, signal: AbortSignal): Promise<{ items: MessageSummaryDto[]; cursor: string | null; hasOlder: boolean }> {
    const items: MessageSummaryDto[] = [];
    let cursor: string | null = null;
    let hasOlder = false;
    do {
      const page = await messageApi.list(
        {
          ...view.value,
          filter: filter.value,
          limit: Math.min(MAX_PAGE_SIZE, targetCount - items.length),
          ...(isSearching.value && { search: search.value.trim() }),
          ...(cursor && { cursor }),
        },
        signal,
      );
      items.push(...page.items);
      cursor = page.nextCursor;
      hasOlder = page.hasOlderOnServer;
    } while (cursor && items.length < targetCount);
    return { items, cursor, hasOlder };
  }

  async function loadWindow(targetCount: number): Promise<void> {
    const version = queryVersion;
    try {
      const { items, cursor, hasOlder } = await fetchPages(targetCount, abortController.signal);
      if (version !== queryVersion) {
        return;
      }
      messages.value = mergeExtras(items, cursor === null);
      nextCursor.value = cursor;
      hasOlderOnServer.value = hasOlder;
      failure.value = null;
      dropMissingChecks();
    } catch (error) {
      if (version === queryVersion && !isAbortError(error)) {
        failure.value = describeFailure(error);
      }
    } finally {
      if (version === queryVersion) {
        isLoading.value = false;
      }
    }
  }

  async function restartQuery(): Promise<void> {
    queryVersion += 1;
    abortController.abort();
    abortController = new AbortController();
    retainedMessages.clear();
    remoteMatches = [];
    remoteSearchStatus.value = 'idle';
    remoteSearchFailure.value = null;
    isLoading.value = true;
    isLoadingMore.value = false;
    clearChecked();
    await loadWindow(PAGE_SIZE);
  }

  /** 先显示本地缓存，再向服务器确认有没有变化 */
  async function openView(nextView: MessageView): Promise<void> {
    const isUnchanged = isSameView(view.value, nextView) && messages.value.length > 0;
    if (!isUnchanged) {
      view.value = nextView;
      filter.value = 'all';
      search.value = '';
      messages.value = [];
      selectedId.value = null;
      refreshFailure.value = null;
      await restartQuery();
    }
    await refresh();
  }

  async function setFilter(nextFilter: MessageFilter): Promise<void> {
    filter.value = nextFilter;
    await restartQuery();
  }

  async function setSearch(nextSearch: string): Promise<void> {
    if (search.value === nextSearch) {
      return;
    }
    search.value = nextSearch;
    await restartQuery();
  }

  async function refresh(): Promise<void> {
    const requestedView = view.value;
    isRefreshing.value = true;
    try {
      await messageApi.refresh(requestedView);
      refreshFailure.value = null;
    } catch (error) {
      if (isSameView(requestedView, view.value)) {
        refreshFailure.value = describeFailure(error);
      }
    } finally {
      if (isSameView(requestedView, view.value)) {
        isRefreshing.value = false;
      }
    }
  }

  function reload(): Promise<void> {
    return loadWindow(Math.max(PAGE_SIZE, messages.value.length));
  }

  const reloader = createCoalescer(RELOAD_DELAY_MS, () => void reload());

  /** 滚动到底时调用：先翻本地分页，本地到底后再向服务器取更早的邮件 */
  async function loadMore({ isManual = false } = {}): Promise<void> {
    if (isLoading.value || isLoadingMore.value) {
      return;
    }
    const canAskServer = hasOlderOnServer.value && (isManual || !isConditionalView.value);
    if (!nextCursor.value && !canAskServer) {
      return;
    }
    const version = queryVersion;
    isLoadingMore.value = true;
    try {
      if (!nextCursor.value) {
        await messageApi.loadOlder(view.value);
      }
      if (version === queryVersion) {
        await loadWindow(messages.value.length + PAGE_SIZE);
      }
    } catch (error) {
      if (version === queryVersion) {
        refreshFailure.value = describeFailure(error);
      }
    } finally {
      if (version === queryVersion) {
        isLoadingMore.value = false;
      }
    }
  }

  async function searchOnServer(): Promise<void> {
    const version = queryVersion;
    remoteSearchStatus.value = 'searching';
    remoteSearchFailure.value = null;
    try {
      const { items } = await messageApi.searchRemotely({ ...view.value, search: search.value.trim() }, abortController.signal);
      if (version === queryVersion) {
        remoteMatches = items;
        messages.value = mergeExtras(messages.value, nextCursor.value === null);
        remoteSearchStatus.value = 'done';
      }
    } catch (error) {
      if (version === queryVersion && !isAbortError(error)) {
        remoteSearchFailure.value = describeFailure(error);
        remoteSearchStatus.value = 'failed';
      }
    }
  }

  // ---------- 本地更新 ----------

  function applyFlags(messageIds: readonly number[], flags: MessageFlags): void {
    const affectedIds = new Set(messageIds);
    messages.value = messages.value.map((message) => {
      if (!affectedIds.has(message.id)) {
        return message;
      }
      const updatedMessage = { ...message, ...flags };
      if (isConditionalView.value) {
        retainedMessages.set(message.id, updatedMessage);
      }
      return updatedMessage;
    });
    remoteMatches = remoteMatches.map((message) => (affectedIds.has(message.id) ? { ...message, ...flags } : message));
  }

  function removeLocally(messageIds: readonly number[], style: DepartureStyle = 'fly'): void {
    const removedIds = new Set(messageIds);
    departure.value = { messageIds: removedIds, style };
    for (const messageId of removedIds) {
      retainedMessages.delete(messageId);
    }
    remoteMatches = remoteMatches.filter(({ id }) => !removedIds.has(id));
    messages.value = messages.value.filter(({ id }) => !removedIds.has(id));
    dropMissingChecks();
  }

  // ---------- 选中与多选 ----------

  function select(messageId: number | null): void {
    selectedId.value = messageId;
  }

  function requestOpen(message: MessageSummaryDto | null): void {
    requestedMessage.value = message;
  }

  /** 邮件被移走后接着看下一封；已经是最后一封时看上一封 */
  function findNeighborId(removedIds: ReadonlySet<number>): number | null {
    const currentIndex = messages.value.findIndex(({ id }) => id === selectedId.value);
    const isAvailable = ({ id }: MessageSummaryDto): boolean => !removedIds.has(id);
    const nextMessage = messages.value.slice(currentIndex + 1).find(isAvailable);
    return (nextMessage ?? messages.value.slice(0, Math.max(0, currentIndex)).findLast(isAvailable))?.id ?? null;
  }

  function findAdjacentId(step: 1 | -1): number | null {
    const currentIndex = messages.value.findIndex(({ id }) => id === selectedId.value);
    const targetIndex = currentIndex < 0 ? 0 : currentIndex + step;
    return messages.value[targetIndex]?.id ?? null;
  }

  function setChecked(nextIds: Iterable<number>): void {
    checkedIds.value = new Set(nextIds);
  }

  function toggleChecked(messageId: number): void {
    const nextIds = new Set(checkedIds.value);
    if (!nextIds.delete(messageId)) {
      nextIds.add(messageId);
    }
    checkAnchorId = messageId;
    setChecked(nextIds);
  }

  /** 按住 Shift 点击：选中上次勾选（或正在阅读）的邮件到当前邮件之间的全部 */
  function checkRange(messageId: number): void {
    const ids = messages.value.map(({ id }) => id);
    const anchorIndex = ids.indexOf(checkAnchorId ?? selectedId.value ?? messageId);
    const targetIndex = ids.indexOf(messageId);
    const [start, end] = anchorIndex < targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
    setChecked([...checkedIds.value, ...ids.slice(Math.max(0, start), end + 1)]);
  }

  function checkAll(): void {
    setChecked(messages.value.map(({ id }) => id));
  }

  function clearChecked(): void {
    checkAnchorId = null;
    if (checkedIds.value.size > 0) {
      setChecked([]);
    }
  }

  function dropMissingChecks(): void {
    if (checkedIds.value.size > 0) {
      setChecked([...checkedIds.value].filter((id) => messageById.value.has(id)));
    }
  }

  return {
    view,
    filter,
    search,
    messages,
    messageById,
    nextCursor,
    hasOlderOnServer,
    isLoading,
    isLoadingMore,
    isRefreshing,
    failure,
    refreshFailure,
    remoteSearchStatus,
    remoteSearchFailure,
    isSearching,
    isConditionalView,
    selectedId,
    selectedMessage,
    requestedMessage,
    checkedIds,
    openView,
    setFilter,
    setSearch,
    refresh,
    reload,
    scheduleReload: reloader.trigger,
    loadMore,
    searchOnServer,
    applyFlags,
    departure,
    removeLocally,
    select,
    requestOpen,
    findNeighborId,
    findAdjacentId,
    toggleChecked,
    checkRange,
    checkAll,
    clearChecked,
  };
});

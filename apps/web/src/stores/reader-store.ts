import type { MessageDetailDto, MessageSummaryDto } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { describeFailure, isAbortError, type DisplayFailure } from '../api/http-client.ts';
import { messageApi } from '../api/message-api.ts';
import { createCoalescer } from '../utils/schedule.ts';
import type { MessageFlags } from './mailbox-store.ts';

const MAX_CACHED_DETAILS = 40;
const FOLLOW_CHANGES_DELAY_MS = 300;

/** 正在阅读的邮件。头部信息先用列表里的摘要显示，正文随后到达 */
export const useReaderStore = defineStore('reader', () => {
  const summary = shallowRef<MessageSummaryDto | null>(null);
  const detail = shallowRef<MessageDetailDto | null>(null);
  const thread = shallowRef<MessageSummaryDto[]>([]);
  const isLoading = ref(false);
  const failure = shallowRef<DisplayFailure | null>(null);

  /** 近期看过的邮件，来回切换时不再闪现加载状态；Map 保持插入顺序，天然适合做最近最少使用淘汰 */
  const detailCache = new Map<number, MessageDetailDto>();
  let abortController = new AbortController();

  const messageId = computed(() => summary.value?.id ?? null);

  function remember(message: MessageDetailDto): void {
    detailCache.delete(message.id);
    detailCache.set(message.id, message);
    const oldestId = detailCache.keys().next().value;
    if (detailCache.size > MAX_CACHED_DETAILS && oldestId !== undefined) {
      detailCache.delete(oldestId);
    }
  }

  async function loadDetail(targetId: number, signal: AbortSignal): Promise<void> {
    isLoading.value = true;
    failure.value = null;
    try {
      const message = await messageApi.getDetail(targetId, signal);
      remember(message);
      if (messageId.value === targetId) {
        detail.value = message;
      }
    } catch (error) {
      if (messageId.value === targetId && !isAbortError(error)) {
        failure.value = describeFailure(error);
      }
    } finally {
      if (messageId.value === targetId && !signal.aborted) {
        isLoading.value = false;
      }
    }
  }

  async function loadThread(targetId: number, signal: AbortSignal): Promise<void> {
    try {
      const relatedMessages = await messageApi.getThread(targetId, signal);
      if (messageId.value === targetId) {
        thread.value = relatedMessages;
      }
    } catch {
      // 往来邮件只是辅助信息，取不到时不显示即可
    }
  }

  /** 收到新信、寄出回信，或在手机等其他设备上改了已读和星标后，让往来邮件与正在读的这封跟上变化 */
  async function followChanges(): Promise<void> {
    const targetId = messageId.value;
    if (targetId === null) {
      return;
    }
    await loadThread(targetId, abortController.signal);
    const latestMessage = messageId.value === targetId ? thread.value.find(({ id }) => id === targetId) : undefined;
    if (latestMessage) {
      applyFlags([targetId], { isRead: latestMessage.isRead, isStarred: latestMessage.isStarred });
    }
  }

  const changeFollower = createCoalescer(FOLLOW_CHANGES_DELAY_MS, () => void followChanges());

  async function open(message: MessageSummaryDto): Promise<void> {
    if (messageId.value === message.id && !failure.value) {
      return;
    }
    abortController.abort();
    abortController = new AbortController();
    const { signal } = abortController;
    const isSameThread = thread.value.some(({ id }) => id === message.id);
    summary.value = message;
    detail.value = detailCache.get(message.id) ?? null;
    failure.value = null;
    if (!isSameThread) {
      thread.value = [];
    }
    const tasks = [loadThread(message.id, signal)];
    if (detail.value) {
      isLoading.value = false;
    } else {
      tasks.push(loadDetail(message.id, signal));
    }
    await Promise.all(tasks);
  }

  async function retry(): Promise<void> {
    if (summary.value) {
      await loadDetail(summary.value.id, abortController.signal);
    }
  }

  function close(): void {
    abortController.abort();
    summary.value = null;
    detail.value = null;
    thread.value = [];
    failure.value = null;
    isLoading.value = false;
  }

  function applyFlags(messageIds: readonly number[], flags: MessageFlags): void {
    const affectedIds = new Set(messageIds);
    for (const messageId of affectedIds) {
      const cachedDetail = detailCache.get(messageId);
      if (cachedDetail) {
        detailCache.set(messageId, { ...cachedDetail, ...flags });
      }
    }
    if (summary.value && affectedIds.has(summary.value.id)) {
      summary.value = { ...summary.value, ...flags };
      detail.value = detail.value && { ...detail.value, ...flags };
    }
    thread.value = thread.value.map((message) => (affectedIds.has(message.id) ? { ...message, ...flags } : message));
  }

  /** 信任发件人后，已缓存的同一发件人邮件也要立即生效 */
  function markSenderTrusted(address: string): void {
    const normalizedAddress = address.toLowerCase();
    for (const [cachedId, message] of detailCache) {
      if (message.from?.address.toLowerCase() === normalizedAddress) {
        detailCache.set(cachedId, { ...message, isSenderTrusted: true });
      }
    }
    if (detail.value?.from?.address.toLowerCase() === normalizedAddress) {
      detail.value = { ...detail.value, isSenderTrusted: true };
    }
  }

  return {
    summary,
    detail,
    thread,
    isLoading,
    failure,
    messageId,
    open,
    retry,
    close,
    scheduleFollowChanges: changeFollower.trigger,
    applyFlags,
    markSenderTrusted,
  };
});

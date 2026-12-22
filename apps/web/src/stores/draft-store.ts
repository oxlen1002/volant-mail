import type { DraftDto } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { draftApi } from '../api/draft-api.ts';

/** 保存在本机的草稿，以及正在排队、发送或发送失败的邮件 */
export const useDraftStore = defineStore('draft', () => {
  const drafts = shallowRef<DraftDto[]>([]);

  const draftById = computed(() => new Map(drafts.value.map((draft) => [draft.id, draft])));
  const failedDrafts = computed(() => drafts.value.filter(({ status }) => status === 'failed'));
  /** 因网络不通而等待自动重试的邮件；撤回期内的正常排队不算 */
  const waitingDrafts = computed(() => drafts.value.filter(({ status, failure }) => status === 'queued' && failure !== null));

  function replaceAll(nextDrafts: DraftDto[]): void {
    drafts.value = [...nextDrafts].sort((left, right) => right.updatedAt - left.updatedAt);
  }

  async function load(): Promise<void> {
    replaceAll(await draftApi.list());
  }

  function upsert(draft: DraftDto): void {
    replaceAll([...drafts.value.filter(({ id }) => id !== draft.id), draft]);
  }

  function removeLocally(draftId: string): void {
    drafts.value = drafts.value.filter(({ id }) => id !== draftId);
  }

  function removeAccount(accountId: string): void {
    drafts.value = drafts.value.filter((draft) => draft.accountId !== accountId);
  }

  return { drafts, draftById, failedDrafts, waitingDrafts, load, upsert, removeLocally, removeAccount };
});

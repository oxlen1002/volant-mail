import type { FolderDto, FolderRole } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { messageApi } from '../api/message-api.ts';
import { createCoalescer } from '../utils/schedule.ts';

const RELOAD_DELAY_MS = 200;

export const useFolderStore = defineStore('folder', () => {
  const folders = shallowRef<FolderDto[]>([]);

  const folderById = computed(() => new Map(folders.value.map((folder) => [folder.id, folder])));
  const foldersByAccount = computed(() => Map.groupBy(folders.value, (folder) => folder.accountId));
  /** 各角色在所有账户中的未读总数 */
  const unreadCountByRole = computed(() => {
    const counts = new Map<FolderRole, number>();
    for (const { role, unreadCount } of folders.value) {
      if (role) {
        counts.set(role, (counts.get(role) ?? 0) + unreadCount);
      }
    }
    return counts;
  });
  const inboxUnreadCount = computed(() => unreadCountByRole.value.get('inbox') ?? 0);

  async function load(): Promise<void> {
    folders.value = await messageApi.listFolders();
  }

  const reloader = createCoalescer(RELOAD_DELAY_MS, () => {
    // 失败时保留现有数据，下一次变更事件会再次触发
    load().catch(() => undefined);
  });

  function findRoleFolder(accountId: string, role: FolderRole): FolderDto | null {
    return foldersByAccount.value.get(accountId)?.find((folder) => folder.role === role) ?? null;
  }

  function removeAccount(accountId: string): void {
    folders.value = folders.value.filter((folder) => folder.accountId !== accountId);
  }

  return {
    folders,
    folderById,
    foldersByAccount,
    unreadCountByRole,
    inboxUnreadCount,
    load,
    scheduleReload: reloader.trigger,
    findRoleFolder,
    removeAccount,
  };
});

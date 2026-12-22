import type { FolderRole } from '@volant/shared/contracts';

export interface FolderRecord {
  id: number;
  accountId: string;
  path: string;
  name: string;
  parentPath: string;
  delimiter: string;
  role: FolderRole | null;
  isSelectable: boolean;
  /** UIDVALIDITY 变化意味着服务器重建了文件夹，本地缓存必须整体作废 */
  uidValidity: string | null;
  uidNext: number | null;
  highestModseq: string | null;
  /** 已同步的连续窗口下界；窗口之外的邮件只会来自服务器搜索 */
  oldestSyncedUid: number | null;
  hasOlder: boolean;
  totalCount: number;
  unreadCount: number;
  lastSyncedAt: number | null;
}

export interface FolderDescriptor {
  path: string;
  name: string;
  parentPath: string;
  delimiter: string;
  role: FolderRole | null;
  isSelectable: boolean;
}

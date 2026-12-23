import type { FolderRole } from '@volant/shared/contracts';

export interface FolderRecord {
  id: number;
  accountId: string;
  path: string;
  name: string;
  parentPath: string;
  /** 层级分隔符；服务器没有文件夹层级时为空 */
  delimiter: string;
  role: FolderRole | null;
  isSelectable: boolean;
  /** UIDVALIDITY 变化意味着服务器重建了文件夹，本地缓存必须整体作废 */
  uidValidity: string | null;
  /** 上次打开文件夹时服务器预告的下一个 UID；还没同步过，或服务器不报告（网易如此）时为 null */
  uidNext: number | null;
  highestModseq: string | null;
  /** 已同步的连续窗口下界；窗口之外的邮件只会来自服务器搜索 */
  oldestSyncedUid: number | null;
  hasOlder: boolean;
  totalCount: number;
  unreadCount: number;
  /** 最近一次完整同步的时间；首次同步做完之前为 null */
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

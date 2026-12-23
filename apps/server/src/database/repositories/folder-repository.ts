import type { FolderRole } from '@volant/shared/contracts';
import type { FolderDescriptor, FolderRecord } from '../../models/folder-record.ts';
import { type Database, fromFlag, toFlag } from '../database.ts';

interface FolderRow {
  id: number;
  account_id: string;
  path: string;
  name: string;
  parent_path: string;
  delimiter: string;
  role: string | null;
  is_selectable: number;
  uid_validity: string | null;
  uid_next: number | null;
  highest_modseq: string | null;
  oldest_synced_uid: number | null;
  has_older: number;
  total_count: number;
  unread_count: number;
  last_synced_at: number | null;
}

function toFolderRecord(row: FolderRow): FolderRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    path: row.path,
    name: row.name,
    parentPath: row.parent_path,
    delimiter: row.delimiter,
    role: row.role as FolderRole | null,
    isSelectable: fromFlag(row.is_selectable),
    uidValidity: row.uid_validity,
    uidNext: row.uid_next,
    highestModseq: row.highest_modseq,
    oldestSyncedUid: row.oldest_synced_uid,
    hasOlder: fromFlag(row.has_older),
    totalCount: row.total_count,
    unreadCount: row.unread_count,
    lastSyncedAt: row.last_synced_at,
  };
}

export interface FolderSyncState {
  uidValidity: string;
  uidNext: number | null;
  highestModseq: string | null;
  oldestSyncedUid: number | null;
  hasOlder: boolean;
  totalCount: number;
  unreadCount: number;
}

export class FolderRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  listAll(): FolderRecord[] {
    return this.#database
      .all<FolderRow>('SELECT * FROM folders WHERE is_selectable = 1 ORDER BY account_id, path')
      .map(toFolderRecord);
  }

  listByAccount(accountId: string): FolderRecord[] {
    return this.#database
      .all<FolderRow>('SELECT * FROM folders WHERE account_id = :accountId ORDER BY path', { accountId })
      .map(toFolderRecord);
  }

  findById(folderId: number): FolderRecord | null {
    const row = this.#database.get<FolderRow>('SELECT * FROM folders WHERE id = :folderId', { folderId });
    return row ? toFolderRecord(row) : null;
  }

  findByRole(accountId: string, role: FolderRole): FolderRecord | null {
    const row = this.#database.get<FolderRow>(
      'SELECT * FROM folders WHERE account_id = :accountId AND role = :role LIMIT 1',
      { accountId, role },
    );
    return row ? toFolderRecord(row) : null;
  }

  /** 以服务器返回的列表为准：新增、更新，并删除服务器上已不存在的文件夹；返回结构是否有变化 */
  replaceTree(accountId: string, descriptors: FolderDescriptor[]): boolean {
    return this.#database.transaction(() => {
      let changedCount = 0;
      const obsoletePaths = new Set(this.listByAccount(accountId).map((folder) => folder.path));
      for (const descriptor of descriptors) {
        obsoletePaths.delete(descriptor.path);
        changedCount += this.#database.run(
          `INSERT INTO folders (account_id, path, name, parent_path, delimiter, role, is_selectable)
           VALUES (:accountId, :path, :name, :parentPath, :delimiter, :role, :isSelectable)
           ON CONFLICT (account_id, path) DO UPDATE SET
             name = excluded.name, parent_path = excluded.parent_path, delimiter = excluded.delimiter,
             role = excluded.role, is_selectable = excluded.is_selectable
           WHERE (folders.name, folders.parent_path, folders.delimiter, folders.role, folders.is_selectable)
             IS NOT (excluded.name, excluded.parent_path, excluded.delimiter, excluded.role, excluded.is_selectable)`,
          {
            accountId,
            path: descriptor.path,
            name: descriptor.name,
            parentPath: descriptor.parentPath,
            delimiter: descriptor.delimiter,
            role: descriptor.role,
            isSelectable: toFlag(descriptor.isSelectable),
          },
        ).changes;
      }
      for (const path of obsoletePaths) {
        this.#database.run('DELETE FROM folders WHERE account_id = :accountId AND path = :path', { accountId, path });
      }
      return changedCount > 0 || obsoletePaths.size > 0;
    });
  }

  updateCounts(folderId: number, counts: { totalCount: number; unreadCount: number }): void {
    this.#database.run('UPDATE folders SET total_count = :totalCount, unread_count = :unreadCount WHERE id = :folderId', {
      folderId,
      ...counts,
    });
  }

  adjustCounts(folderId: number, delta: { total: number; unread: number }): void {
    this.#database.run(
      `UPDATE folders
       SET total_count = MAX(0, total_count + :total), unread_count = MAX(0, unread_count + :unread)
       WHERE id = :folderId`,
      { folderId, total: delta.total, unread: delta.unread },
    );
  }

  /**
   * 从头开始同步一个文件夹。邮件是边同步边显示的，用户可能马上就去操作，
   * 因此先记下这些 UID 属于哪个 UIDVALIDITY，排队的操作才能对上号。
   */
  beginInitialSync(folderId: number, uidValidity: string): void {
    this.#database.run(
      `UPDATE folders SET
         uid_validity = :uidValidity, uid_next = NULL, highest_modseq = NULL,
         oldest_synced_uid = NULL, has_older = 1, last_synced_at = NULL
       WHERE id = :folderId`,
      { folderId, uidValidity },
    );
  }

  saveSyncState(folderId: number, state: FolderSyncState): void {
    this.#database.run(
      `UPDATE folders SET
         uid_validity = :uidValidity, uid_next = :uidNext, highest_modseq = :highestModseq,
         oldest_synced_uid = :oldestSyncedUid, has_older = :hasOlder,
         total_count = :totalCount, unread_count = :unreadCount, last_synced_at = :lastSyncedAt
       WHERE id = :folderId`,
      {
        folderId,
        uidValidity: state.uidValidity,
        uidNext: state.uidNext,
        highestModseq: state.highestModseq,
        oldestSyncedUid: state.oldestSyncedUid,
        hasOlder: toFlag(state.hasOlder),
        totalCount: state.totalCount,
        unreadCount: state.unreadCount,
        lastSyncedAt: Date.now(),
      },
    );
  }

  extendWindow(folderId: number, window: { oldestSyncedUid: number | null; hasOlder: boolean }): void {
    this.#database.run(
      'UPDATE folders SET oldest_synced_uid = :oldestSyncedUid, has_older = :hasOlder WHERE id = :folderId',
      { folderId, oldestSyncedUid: window.oldestSyncedUid, hasOlder: toFlag(window.hasOlder) },
    );
  }
}

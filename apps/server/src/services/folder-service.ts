import type { FolderDto, FolderRole, MessageScope, MessageView } from '@volant/shared/contracts';
import type { ImapFlow } from 'imapflow';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import { AppError } from '../utils/app-error.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

/** 可以作为移动目标的角色 */
export type TargetRole = 'inbox' | 'archive' | 'junk' | 'trash';

const ROLE_DISPLAY_ORDER: readonly FolderRole[] = [
  'inbox',
  'flagged',
  'drafts',
  'sent',
  'archive',
  'all',
  'junk',
  'trash',
];

/** 每个聚合视图对应的文件夹角色；刷新与加载更早时据此决定要访问哪些文件夹 */
const SCOPE_ROLES: Record<Exclude<MessageScope, 'folder'>, readonly FolderRole[]> = {
  inbox: ['inbox'],
  unread: ['inbox'],
  starred: ['inbox', 'flagged'],
  sent: ['sent'],
  drafts: ['drafts'],
  archive: ['archive', 'all'],
  junk: ['junk'],
  trash: ['trash'],
  'all-mail': ['inbox', 'sent', 'archive', 'all'],
};

/** 服务器缺少对应文件夹时新建的名称，选用各家客户端都能识别的英文名 */
const NEW_FOLDER_NAMES: Record<TargetRole, string> = {
  inbox: 'INBOX',
  archive: 'Archive',
  junk: 'Junk',
  trash: 'Trash',
};

interface FolderServiceDependencies {
  accounts: AccountRepository;
  folders: FolderRepository;
  coordinator: SyncCoordinator;
}

function getRoleRank(role: FolderRole | null): number {
  return role ? ROLE_DISPLAY_ORDER.indexOf(role) : ROLE_DISPLAY_ORDER.length;
}

function compareFolders(left: FolderRecord, right: FolderRecord): number {
  return getRoleRank(left.role) - getRoleRank(right.role) || left.path.localeCompare(right.path, 'zh-CN');
}

export class FolderService {
  readonly #accounts: AccountRepository;
  readonly #folders: FolderRepository;
  readonly #coordinator: SyncCoordinator;

  constructor(dependencies: FolderServiceDependencies) {
    this.#accounts = dependencies.accounts;
    this.#folders = dependencies.folders;
    this.#coordinator = dependencies.coordinator;
  }

  list(): FolderDto[] {
    return this.#accounts.list().flatMap((account) => {
      const folders = this.#folders.listByAccount(account.id).filter((folder) => folder.isSelectable);
      const customPaths = new Set(folders.filter((folder) => folder.role === null).map((folder) => folder.path));
      return folders.sort(compareFolders).map((folder) => ({
        id: folder.id,
        accountId: folder.accountId,
        path: folder.path,
        name: folder.name,
        depth: this.#measureDepth(folder, customPaths),
        role: folder.role,
        totalCount: folder.totalCount,
        unreadCount: folder.unreadCount,
      }));
    });
  }

  /** 视图涉及的全部文件夹；指定账户时只取该账户的 */
  resolveView(view: MessageView): FolderRecord[] {
    if (view.scope === 'folder') {
      const folder = view.folderId === undefined ? null : this.#folders.findById(view.folderId);
      if (!folder) {
        throw new AppError('FOLDER_NOT_FOUND');
      }
      return [folder];
    }
    const roles = new Set<FolderRole | null>(SCOPE_ROLES[view.scope]);
    return this.#folders
      .listAll()
      .filter((folder) => roles.has(folder.role) && (!view.accountId || folder.accountId === view.accountId));
  }

  /** “全部已读”的作用范围：未读视图横跨所有普通文件夹，其余与视图一致 */
  resolveUnreadFolders(view: MessageView): FolderRecord[] {
    const candidates =
      view.scope === 'unread'
        ? this.#folders
            .listAll()
            .filter((folder) => !['junk', 'trash', 'drafts'].includes(folder.role ?? ''))
            .filter((folder) => !view.accountId || folder.accountId === view.accountId)
        : this.resolveView(view);
    return candidates.filter((folder) => folder.unreadCount > 0 && folder.lastSyncedAt !== null);
  }

  /** 找到账户里承担该角色的文件夹，服务器上没有时创建一个 */
  async ensureRoleFolder(accountId: string, role: TargetRole): Promise<FolderRecord> {
    const existingFolder = this.#findRoleFolder(accountId, role);
    if (existingFolder) {
      return existingFolder;
    }
    await this.#coordinator.runInteractive(accountId, async (client: ImapFlow) => {
      await client.mailboxCreate(NEW_FOLDER_NAMES[role]);
      await this.#coordinator.refreshFolderTree(accountId, client);
    });
    const createdFolder = this.#findRoleFolder(accountId, role);
    if (!createdFolder) {
      throw new AppError('FOLDER_NOT_FOUND', { detail: `服务器没有提供“${NEW_FOLDER_NAMES[role]}”文件夹` });
    }
    return createdFolder;
  }

  /** Gmail 没有单独的归档文件夹，移到“所有邮件”即为归档 */
  #findRoleFolder(accountId: string, role: TargetRole): FolderRecord | null {
    const folder = this.#folders.findByRole(accountId, role);
    return folder ?? (role === 'archive' ? this.#folders.findByRole(accountId, 'all') : null);
  }

  /** 只统计界面上可见的自定义上级；[Gmail]、INBOX 这类容器不应让子文件夹产生缩进 */
  #measureDepth(folder: FolderRecord, customPaths: Set<string>): number {
    if (folder.role !== null || !folder.delimiter) {
      return 0;
    }
    const segments = folder.path.split(folder.delimiter);
    const ancestorPaths = segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join(folder.delimiter));
    return ancestorPaths.filter((ancestorPath) => customPaths.has(ancestorPath)).length;
  }
}

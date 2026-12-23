import type { FolderRole } from '@volant/shared/contracts';
import type { ImapFlow, ListResponse } from 'imapflow';
import type { FolderDescriptor } from '../../models/folder-record.ts';
import { AppError } from '../../utils/app-error.ts';

const ROLE_BY_SPECIAL_USE: Record<string, FolderRole> = {
  '\\inbox': 'inbox',
  '\\sent': 'sent',
  '\\drafts': 'drafts',
  '\\archive': 'archive',
  '\\junk': 'junk',
  '\\trash': 'trash',
  '\\all': 'all',
  '\\flagged': 'flagged',
};

/** 飞书等服务器不声明 SPECIAL-USE，国内服务商的文件夹又常用中文名，只能按名称识别 */
const ROLE_NAMES: Record<Exclude<FolderRole, 'inbox' | 'all' | 'flagged'>, readonly string[]> = {
  sent: ['sent', 'sent messages', 'sent items', 'sent mail', '已发送', '已发送邮件', '已发邮件', '已发送郵件', '寄件備份', '发件箱'],
  drafts: ['drafts', 'draft', '草稿', '草稿箱', '草稿夹', '草稿匣'],
  archive: ['archive', 'archives', 'archived', '归档', '已归档', '归档邮件', '封存'],
  junk: ['junk', 'junk e-mail', 'junk email', 'spam', 'bulk', 'bulk mail', '垃圾邮件', '垃圾箱', '垃圾信件', '垃圾郵件'],
  trash: ['trash', 'deleted', 'deleted messages', 'deleted items', '已删除', '已删除邮件', '回收站', '垃圾桶', '删除的邮件', '已刪除的郵件'],
};

const ROLE_BY_NAME = new Map<string, FolderRole>(
  Object.entries(ROLE_NAMES).flatMap(([role, names]) => names.map((name) => [name, role as FolderRole] as const)),
);

interface RoleCandidate {
  path: string;
  role: FolderRole;
  /** 数值越小越可信：服务器明确声明优先于按名称猜测 */
  confidence: number;
  depth: number;
}

function toRoleCandidate(entry: ListResponse): RoleCandidate | null {
  const depth = entry.parent.length;
  if (entry.path.toUpperCase() === 'INBOX') {
    return { path: entry.path, role: 'inbox', confidence: 0, depth };
  }
  const declaredRole = entry.specialUse ? ROLE_BY_SPECIAL_USE[entry.specialUse.toLowerCase()] : undefined;
  if (declaredRole && declaredRole !== 'inbox') {
    return { path: entry.path, role: declaredRole, confidence: entry.specialUseSource === 'name' ? 2 : 1, depth };
  }
  const guessedRole = ROLE_BY_NAME.get(entry.name.trim().toLowerCase());
  return guessedRole ? { path: entry.path, role: guessedRole, confidence: 3, depth } : null;
}

/** 每个角色只分配给一个文件夹，否则归档、删除等操作会不知道移到哪里 */
function assignRoles(entries: ListResponse[]): Map<string, FolderRole> {
  const candidates = entries
    .map(toRoleCandidate)
    .filter((candidate) => candidate !== null)
    .sort((left, right) => left.confidence - right.confidence || left.depth - right.depth);
  const roleByPath = new Map<string, FolderRole>();
  const assignedRoles = new Set<FolderRole>();
  for (const { path, role } of candidates) {
    if (!assignedRoles.has(role)) {
      assignedRoles.add(role);
      roleByPath.set(path, role);
    }
  }
  return roleByPath;
}

export function toFolderDescriptors(entries: ListResponse[]): FolderDescriptor[] {
  const roleByPath = assignRoles(entries.filter((entry) => !isUnselectable(entry)));
  return entries.map((entry) => ({
    path: entry.path,
    name: entry.name,
    parentPath: entry.parentPath,
    // 服务器没有文件夹层级时分隔符为 NIL，协议库给出的是 undefined，与它的类型声明不符
    delimiter: entry.delimiter ?? '',
    role: roleByPath.get(entry.path) ?? null,
    isSelectable: !isUnselectable(entry),
  }));
}

/** 收件箱按协议必然存在；列表里没有它说明响应不完整，不能据此清理本地文件夹 */
export async function readFolderDescriptors(client: ImapFlow): Promise<FolderDescriptor[]> {
  const descriptors = toFolderDescriptors(await client.list());
  if (!descriptors.some((descriptor) => descriptor.role === 'inbox')) {
    throw new AppError('MAIL_SERVER_ERROR', { detail: '服务器返回的文件夹列表不完整' });
  }
  return descriptors;
}

function isUnselectable(entry: ListResponse): boolean {
  return [...entry.flags].some((flag) => /^\\(noselect|nonexistent)$/i.test(flag));
}

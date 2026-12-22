import type { FolderRole, MessageFilter, MessageScope } from '@volant/shared/contracts';
import type { IconName } from './icons.ts';

export type UnifiedScope = Exclude<MessageScope, 'folder'>;

export interface MailViewDefinition {
  scope: UnifiedScope;
  label: string;
  icon: IconName;
  /** 列表为空时的说明 */
  emptyTitle: string;
  emptyHint: string;
}

/** 侧栏里的聚合视图，顺序即显示顺序 */
export const MAIL_VIEWS: readonly MailViewDefinition[] = [
  { scope: 'inbox', label: '收件箱', icon: 'tray', emptyTitle: '收件箱空空如也', emptyHint: '新邮件到达时会自动出现在这里' },
  { scope: 'unread', label: '未读', icon: 'envelope-simple', emptyTitle: '没有未读邮件', emptyHint: '都读完了，去喝杯茶吧' },
  { scope: 'starred', label: '星标', icon: 'star', emptyTitle: '还没有星标邮件', emptyHint: '给重要的信加上星标，随时回来找它' },
  { scope: 'drafts', label: '草稿', icon: 'pencil-simple', emptyTitle: '没有草稿', emptyHint: '没写完的信会自动保存在这里' },
  { scope: 'sent', label: '已发送', icon: 'paper-plane-tilt', emptyTitle: '还没有寄出过邮件', emptyHint: '寄出的信会在这里留一份底' },
  { scope: 'archive', label: '归档', icon: 'archive', emptyTitle: '归档里没有邮件', emptyHint: '处理完的邮件可以按 E 归档' },
  { scope: 'junk', label: '垃圾邮件', icon: 'warning-octagon', emptyTitle: '没有垃圾邮件', emptyHint: '可疑的邮件会被放到这里' },
  { scope: 'trash', label: '已删除', icon: 'trash', emptyTitle: '已删除里没有邮件', emptyHint: '删除的邮件会先放在这里' },
];

const VIEW_INDEX = new Map(MAIL_VIEWS.map((view) => [view.scope, view]));

export const ALL_MAIL_VIEW: MailViewDefinition = {
  scope: 'all-mail',
  label: '全部邮件',
  icon: 'envelope-open',
  emptyTitle: '没有邮件',
  emptyHint: '同步完成后邮件会出现在这里',
};

export function getMailView(scope: UnifiedScope): MailViewDefinition {
  return VIEW_INDEX.get(scope) ?? ALL_MAIL_VIEW;
}

export function isUnifiedScope(value: string): value is UnifiedScope {
  return value === 'all-mail' || VIEW_INDEX.has(value as UnifiedScope);
}

const FOLDER_ROLE_ICONS: Record<FolderRole, IconName> = {
  inbox: 'tray',
  sent: 'paper-plane-tilt',
  drafts: 'pencil-simple',
  archive: 'archive',
  junk: 'warning-octagon',
  trash: 'trash',
  all: 'envelope-open',
  flagged: 'star',
};

/** 各家服务器对系统文件夹的命名不一，统一显示为熟悉的名称 */
const FOLDER_ROLE_LABELS: Record<FolderRole, string> = {
  inbox: '收件箱',
  sent: '已发送',
  drafts: '草稿',
  archive: '归档',
  junk: '垃圾邮件',
  trash: '已删除',
  all: '所有邮件',
  flagged: '已加星标',
};

export function getFolderIcon(role: FolderRole | null): IconName {
  return role ? FOLDER_ROLE_ICONS[role] : 'folder-simple';
}

export function getFolderLabel(folder: { role: FolderRole | null; name: string }): string {
  return folder.role ? FOLDER_ROLE_LABELS[folder.role] : folder.name;
}

export const MESSAGE_FILTER_OPTIONS: ReadonlyArray<{ value: MessageFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'unread', label: '未读' },
  { value: 'starred', label: '星标' },
  { value: 'attachments', label: '有附件' },
];

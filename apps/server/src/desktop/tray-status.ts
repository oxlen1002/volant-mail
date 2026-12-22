import type { AccountDto, FolderDto } from '@volant/shared/contracts';

export interface TrayStatus {
  unreadCount: number;
  /** 鼠标停在托盘图标上时显示 */
  statusText: string;
}

function describeConnection(accounts: readonly AccountDto[]): string | null {
  const expiredCount = accounts.filter(({ status }) => status === 'auth-required').length;
  if (expiredCount > 0) {
    return `${expiredCount} 个邮箱需要重新登录`;
  }
  return accounts.every(({ status }) => status === 'offline') ? '连不上邮件服务器，正在重试' : null;
}

export function describeTrayStatus(accounts: readonly AccountDto[], folders: readonly FolderDto[]): TrayStatus {
  if (accounts.length === 0) {
    return { unreadCount: 0, statusText: '还没有添加邮箱' };
  }
  const unreadCount = folders.filter(({ role }) => role === 'inbox').reduce((total, folder) => total + folder.unreadCount, 0);
  const unreadText = unreadCount > 0 ? `${unreadCount} 封未读` : '没有未读邮件';
  return { unreadCount, statusText: [unreadText, describeConnection(accounts)].filter(Boolean).join('\n') };
}

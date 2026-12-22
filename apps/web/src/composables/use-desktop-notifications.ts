import type { AccountDto, MessageSummaryDto, ServerEvent } from '@volant/shared/contracts';
import { getShortName } from '@volant/shared/mail-address';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { useSystemStore } from '../stores/system-store.ts';

/** 一次到达的邮件较多时合并成一条，避免通知刷屏 */
const MAX_SEPARATE_NOTIFICATIONS = 3;

export type NotificationPermissionState = NotificationPermission | 'unsupported';
type ReceivedMails = Pick<Extract<ServerEvent, { type: 'messages.received' }>, 'messages' | 'receivedCount'>;

export function getNotificationPermission(): NotificationPermissionState {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

/** 必须由用户点击触发，浏览器才会弹出授权询问 */
export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  return 'Notification' in window ? Notification.requestPermission() : 'unsupported';
}

/** 与任务栏、标题栏用同一个图标 */
function getPageIcon(): string {
  return document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? '';
}

function notify(title: string, body: string, tag: string, onClick: () => void): void {
  const notification = new Notification(title, { body, tag, icon: getPageIcon() });
  notification.onclick = () => {
    window.focus();
    onClick();
    notification.close();
  };
}

/** 窗口在前台时用户自己就能看到新邮件，不再重复提醒；有桌面程序时由它通知，窗口关掉后也收得到 */
export function showMailNotification(
  { messages, receivedCount }: ReceivedMails,
  account: AccountDto | null,
  open: (message: MessageSummaryDto) => void,
): void {
  const isEnabled =
    !useSystemStore().hasDesktopHost && usePreferenceStore().preferences.desktopNotifications && getNotificationPermission() === 'granted';
  const [latestMessage] = messages;
  if (!isEnabled || document.hasFocus() || !latestMessage) {
    return;
  }
  if (receivedCount > MAX_SEPARATE_NOTIFICATIONS) {
    notify(`${receivedCount} 封新邮件`, account?.email ?? '', `mail-batch-${latestMessage.id}`, () => open(latestMessage));
    return;
  }
  for (const message of messages) {
    const sender = message.from ? getShortName(message.from) : '未知发件人';
    notify(sender, [message.subject || '（无主题）', message.snippet].join('\n'), `mail-${message.id}`, () => open(message));
  }
}

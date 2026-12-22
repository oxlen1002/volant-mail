import type { AccountDto, MessageSummaryDto } from '@volant/shared/contracts';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { getShortName } from '../utils/mail-address.ts';

/** 一次到达的邮件较多时合并成一条，避免通知刷屏 */
const MAX_SEPARATE_NOTIFICATIONS = 3;

export type NotificationPermissionState = NotificationPermission | 'unsupported';

export function getNotificationPermission(): NotificationPermissionState {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

/** 必须由用户点击触发，浏览器才会弹出授权询问 */
export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  return 'Notification' in window ? Notification.requestPermission() : 'unsupported';
}

function notify(title: string, body: string, tag: string, onClick: () => void): void {
  const notification = new Notification(title, { body, tag, icon: '/favicon.svg' });
  notification.onclick = () => {
    window.focus();
    onClick();
    notification.close();
  };
}

/** 窗口在前台时用户自己就能看到新邮件，不再重复提醒 */
export function showMailNotification(
  messages: readonly MessageSummaryDto[],
  account: AccountDto | null,
  open: (message: MessageSummaryDto) => void,
): void {
  const isEnabled = usePreferenceStore().preferences.desktopNotifications && getNotificationPermission() === 'granted';
  const [latestMessage] = messages;
  if (!isEnabled || document.hasFocus() || !latestMessage) {
    return;
  }
  if (messages.length > MAX_SEPARATE_NOTIFICATIONS) {
    notify(`${messages.length} 封新邮件`, account?.email ?? '', `mail-batch-${latestMessage.id}`, () => open(latestMessage));
    return;
  }
  for (const message of messages) {
    const sender = message.from ? getShortName(message.from) : '未知发件人';
    notify(sender, [message.subject || '（无主题）', message.snippet].join('\n'), `mail-${message.id}`, () => open(message));
  }
}

import { PRODUCT_NAME } from '@volant/shared/brand';
import type { AccountDto, DraftDto, MessageSummaryDto } from '@volant/shared/contracts';
import { getShortName } from '@volant/shared/mail-address';

/** 一条系统通知的内容 */
export interface DesktopNotice {
  title: string;
  text: string;
  /** 点击后打开的邮件；没有时只打开窗口 */
  messageId: number | null;
}

/** 合并通知里最多列出几位发件人，再多一行也放不下 */
const MAX_LISTED_SENDERS = 3;
const UNTITLED_SUBJECT = '（无主题）';

/** 第一次关掉窗口时说明一次，否则用户会以为已经退出 */
export const BACKGROUND_NOTICE: DesktopNotice = {
  title: `${PRODUCT_NAME} 仍在后台收信`,
  text: '点任务栏右侧的图标可以重新打开。不需要时，在“设置 → 通用”里关闭后台收信。',
  messageId: null,
};

export const NOTHING_NEW_NOTICE: DesktopNotice = { title: '没有新邮件', text: '刚刚检查过全部收件箱', messageId: null };

function nameSender({ from }: MessageSummaryDto): string {
  return from ? getShortName(from) : '未知发件人';
}

/** 系统同一时间只显示一条，因此同时到达的邮件合并说明。messages 由新到旧排列，数量可能少于 receivedCount */
export function describeReceivedMails(messages: readonly MessageSummaryDto[], receivedCount: number): DesktopNotice | null {
  const [latestMessage] = messages;
  if (!latestMessage) {
    return null;
  }
  const { id: messageId, subject, snippet } = latestMessage;
  if (receivedCount === 1) {
    return { title: nameSender(latestMessage), text: [subject || UNTITLED_SUBJECT, snippet].filter(Boolean).join('\n'), messageId };
  }
  const senders = [...new Set(messages.map(nameSender))];
  const listedSenders = senders.slice(0, MAX_LISTED_SENDERS).join('、');
  const isAbridged = senders.length > MAX_LISTED_SENDERS || receivedCount > messages.length;
  return { title: `${receivedCount} 封新邮件`, text: `来自 ${listedSenders}${isAbridged ? ' 等' : ''}`, messageId };
}

export function describeFailedDelivery({ subject, failure }: DraftDto): DesktopNotice {
  return { title: '有一封邮件没有寄出', text: [subject || UNTITLED_SUBJECT, failure?.message].filter(Boolean).join('\n'), messageId: null };
}

export function describeExpiredLogin({ email, failure }: AccountDto): DesktopNotice {
  return { title: `${email} 需要重新登录`, text: failure?.message ?? '重新登录之前收不到新邮件', messageId: null };
}

export function describeFailedSynchronization(error: unknown): DesktopNotice {
  return { title: '没能收信', text: error instanceof Error ? error.message : String(error), messageId: null };
}

import type { MailAddress } from '@volant/shared/contracts';
import type { MessageBody, MessageRecord } from '../../models/message-record.ts';
import { escapeHtml } from '../text/html-text.ts';

/** 前端切换发件账户时，靠这两个类名定位并替换签名、折叠引用 */
const SIGNATURE_CLASS = 'volant-signature';
const QUOTE_CLASS = 'volant-quote';

const MAX_REFERENCES = 50;
const REPLY_PREFIX = /^\s*(re|aw|sv|回复|答复|回覆)\s*[:：]/i;
const FORWARD_PREFIX = /^\s*(fwd?|wg|转发|轉寄)\s*[:：]/i;

const QUOTE_STYLE = 'margin:8px 0 0;padding:0 0 0 12px;border-left:3px solid #c8d5d2;color:#4a5a57';
const EMPTY_LINE = '<div><br></div>';

const QUOTE_TIME_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** 引用时不需要原邮件的文档外壳；样式表会污染新邮件的排版，同样去掉 */
const DOCUMENT_WRAPPERS = /<(?:!doctype|\/?(?:html|head|body|meta|link|base))\b[^>]*(?:>|$)/gi;
const NON_CONTENT_BLOCKS = /<!--[\s\S]*?(?:-->|$)|<(style|script|title|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;

export function extractBodyHtml({ html, text }: MessageBody): string {
  if (html !== null) {
    return html.replace(NON_CONTENT_BLOCKS, '').replace(DOCUMENT_WRAPPERS, '').trim();
  }
  return escapeHtml(text ?? '').replace(/\r?\n/g, '<br>');
}

export function collectContentIds(html: string): Set<string> {
  const contentIds = new Set<string>();
  for (const [, rawContentId = ''] of html.matchAll(/\bcid:([^"'\s<>)]+)/gi)) {
    contentIds.add(rawContentId);
    try {
      contentIds.add(decodeURIComponent(rawContentId));
    } catch {
      // 含有孤立百分号的编号按原样匹配即可
    }
  }
  return contentIds;
}

function formatAddress({ name, address }: MailAddress): string {
  return escapeHtml(name ? `${name} <${address}>` : address);
}

function formatAddressList(addresses: MailAddress[]): string {
  return addresses.map(formatAddress).join('，');
}

function renderSignature(signatureHtml: string): string {
  return signatureHtml.trim() ? `${EMPTY_LINE}<div class="${SIGNATURE_CLASS}">${signatureHtml}</div>` : '';
}

export function buildBlankBody(signatureHtml: string): string {
  return `${EMPTY_LINE}${renderSignature(signatureHtml)}`;
}

export function buildReplyBody(message: MessageRecord, body: MessageBody, signatureHtml: string): string {
  const sender = message.from ? formatAddress(message.from) : '对方';
  return [
    buildBlankBody(signatureHtml),
    `<div class="${QUOTE_CLASS}">`,
    `<div>${EMPTY_LINE}在 ${QUOTE_TIME_FORMAT.format(message.receivedAt)}，${sender} 写道：</div>`,
    `<blockquote style="${QUOTE_STYLE}">${extractBodyHtml(body)}</blockquote>`,
    '</div>',
  ].join('');
}

export function buildForwardBody(message: MessageRecord, body: MessageBody, signatureHtml: string): string {
  const headerLines = [
    ['发件人', message.from ? formatAddress(message.from) : ''],
    ['日期', QUOTE_TIME_FORMAT.format(message.receivedAt)],
    ['主题', escapeHtml(message.subject)],
    ['收件人', formatAddressList(message.to)],
    ['抄送', formatAddressList(message.cc)],
  ].filter(([, value]) => value);
  return [
    buildBlankBody(signatureHtml),
    `<div class="${QUOTE_CLASS}">`,
    `<div>${EMPTY_LINE}---------- 转发的邮件 ----------<br>`,
    headerLines.map(([label, value]) => `${label}：${value}`).join('<br>'),
    `</div>${EMPTY_LINE}`,
    `<div>${extractBodyHtml(body)}</div>`,
    '</div>',
  ].join('');
}

export function buildReplySubject(subject: string): string {
  return REPLY_PREFIX.test(subject) ? subject : `Re: ${subject}`;
}

export function buildForwardSubject(subject: string): string {
  return FORWARD_PREFIX.test(subject) ? subject : `Fwd: ${subject}`;
}

/** 参考列表过长时保留最早与最近的部分，会话根必须在内（RFC 5322 3.6.4） */
export function buildReferences(message: MessageRecord): string[] {
  const references = [...new Set([...message.references, message.messageIdHeader])].filter(Boolean);
  return references.length <= MAX_REFERENCES
    ? references
    : [...references.slice(0, 1), ...references.slice(1 - MAX_REFERENCES)];
}

function excludeAddresses(addresses: MailAddress[], excludedAddresses: Iterable<string>): MailAddress[] {
  const seenAddresses = new Set([...excludedAddresses].map((address) => address.toLowerCase()));
  return addresses.filter(({ address }) => {
    const normalizedAddress = address.toLowerCase();
    if (seenAddresses.has(normalizedAddress)) {
      return false;
    }
    seenAddresses.add(normalizedAddress);
    return true;
  });
}

/** 回复自己发出的邮件时，收件人应是原来的收件人而不是自己 */
export function resolveReplyRecipients(
  message: MessageRecord,
  ownAddress: string,
  isReplyAll: boolean,
): { to: MailAddress[]; cc: MailAddress[] } {
  const isOwnMessage = message.from?.address.toLowerCase() === ownAddress.toLowerCase();
  if (isOwnMessage) {
    return {
      to: excludeAddresses(message.to, []),
      cc: isReplyAll ? excludeAddresses(message.cc, message.to.map(({ address }) => address)) : [],
    };
  }
  const sender = message.replyTo.length > 0 ? message.replyTo : message.from ? [message.from] : [];
  if (!isReplyAll) {
    return { to: excludeAddresses(sender, []), cc: [] };
  }
  const to = excludeAddresses([...sender, ...message.to], [ownAddress]);
  return {
    to,
    cc: excludeAddresses(message.cc, [ownAddress, ...to.map(({ address }) => address)]),
  };
}

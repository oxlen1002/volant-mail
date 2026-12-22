import type { MailAddress } from '@volant/shared/contracts';
import { AI_POLICY } from '../config/ai-policy.ts';

/** 提供给模型阅读的一封邮件 */
export interface TranscriptMessage {
  from: MailAddress | null;
  to: readonly MailAddress[];
  subject: string;
  sentAt: number;
  attachmentNames: readonly string[];
  text: string;
}

export interface MailTranscript {
  text: string;
  messageCount: number;
  isTruncated: boolean;
}

const OWNER_NAME = 'Me';
const TRUNCATION_MARK = '[... the rest of this email is omitted ...]';
const MAX_HEADER_LENGTH = 300;

const SENT_AT_FORMAT = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'long' });

function toHeaderValue(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_HEADER_LENGTH);
}

function describeAddress({ name, address }: MailAddress, ownerAddress: string): string {
  if (address.toLowerCase() === ownerAddress.toLowerCase()) {
    return OWNER_NAME;
  }
  return toHeaderValue(name ? `${name} <${address}>` : address);
}

/** 正文里若写有同名标签，可能让模型误以为邮件已经结束，需要改写 */
function neutralizeBoundary(text: string): string {
  return text.replace(/<(\/?)mail\b/gi, '<$1 mail');
}

function renderHeader(message: TranscriptMessage, ownerAddress: string): string {
  const { from, to, subject, sentAt, attachmentNames } = message;
  return [
    `From: ${from ? describeAddress(from, ownerAddress) : 'unknown'}`,
    `To: ${toHeaderValue(to.map((address) => describeAddress(address, ownerAddress)).join(', '))}`,
    `Date: ${SENT_AT_FORMAT.format(sentAt)} (${WEEKDAY_FORMAT.format(sentAt)})`,
    `Subject: ${toHeaderValue(subject)}`,
    ...(attachmentNames.length > 0 ? [`Attachments: ${toHeaderValue(attachmentNames.join(', '))}`] : []),
  ].join('\n');
}

/**
 * 把一组往来邮件（按时间正序）整理成模型阅读的文本。
 * 篇幅有限时优先保留最新的邮件，放不下的旧邮件整封舍去，并如实标明不完整。
 */
export function buildMailTranscript(
  messages: readonly TranscriptMessage[],
  { ownerAddress, maxLength }: { ownerAddress: string; maxLength: number },
): MailTranscript {
  const renderedMessages: string[] = [];
  const olderLength = messages.slice(0, -1).reduce((total, { text }) => total + text.length, 0);
  // 前情较短时，省下的篇幅全部留给最新一封
  const newestLengthLimit = Math.max(Math.floor(maxLength * AI_POLICY.summary.newestMessageShare), maxLength - olderLength);
  let remainingLength = maxLength;
  let isTruncated = false;
  for (const [index, message] of messages.toReversed().entries()) {
    const lengthLimit = index === 0 ? newestLengthLimit : remainingLength;
    if (lengthLimit <= 0) {
      break;
    }
    const text = neutralizeBoundary(message.text.trim());
    const isShortened = text.length > lengthLimit;
    isTruncated ||= isShortened;
    const visibleText = isShortened ? `${text.slice(0, lengthLimit)}\n${TRUNCATION_MARK}` : text;
    remainingLength -= Math.min(text.length, lengthLimit);
    renderedMessages.unshift(`<mail>\n${neutralizeBoundary(renderHeader(message, ownerAddress))}\n\n${visibleText}\n</mail>`);
  }
  return {
    text: renderedMessages.join('\n\n'),
    messageCount: renderedMessages.length,
    isTruncated: isTruncated || renderedMessages.length < messages.length,
  };
}

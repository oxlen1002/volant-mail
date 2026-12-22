import type { MailAddress } from '@volant/shared/contracts';
import type { FetchMessageObject, FetchQueryObject, MessageAddressObject } from 'imapflow';
import type { MessageFlags, MessageHeader } from '../../models/message-record.ts';
import { parseBodyStructure } from './body-structure.ts';

const MAX_REFERENCES = 50;
/** 邮件头由发件人随意填写；超长的名字与主题没有阅读价值，只会拖慢列表 */
const MAX_NAME_LENGTH = 200;
const MAX_SUBJECT_LENGTH = 1_000;
const UNREADABLE_SUBJECT = '这封邮件暂时无法读取';

export const HEADER_FETCH_QUERY: FetchQueryObject = {
  uid: true,
  flags: true,
  envelope: true,
  bodyStructure: true,
  internalDate: true,
  size: true,
  headers: ['references', 'list-unsubscribe'],
};

/** 服务器读不出信头与结构时的退路：不涉及邮件内容，至少能让用户知道有这么一封信 */
export const BASIC_FETCH_QUERY: FetchQueryObject = { uid: true, flags: true, internalDate: true, size: true };

function toAddress(source: MessageAddressObject): MailAddress | null {
  const address = source.address?.trim() ?? '';
  const name = source.name?.trim().replace(/^["']|["']$/g, '').slice(0, MAX_NAME_LENGTH) ?? '';
  if (!address && !name) {
    return null;
  }
  return { name: name.toLowerCase() === address.toLowerCase() ? '' : name, address };
}

function toAddressList(sources: MessageAddressObject[] | undefined): MailAddress[] {
  return (sources ?? []).map(toAddress).filter((address) => address !== null && address.address !== '') as MailAddress[];
}

/** 解析少量原始头字段；续行以空白开头，需要先合并 */
function parseRawHeaders(rawHeaders: Buffer | undefined): Map<string, string> {
  const fields = new Map<string, string>();
  const unfolded = (rawHeaders?.toString('utf8') ?? '').replace(/\r?\n[ \t]+/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const separatorIndex = line.indexOf(':');
    if (separatorIndex > 0) {
      fields.set(line.slice(0, separatorIndex).trim().toLowerCase(), line.slice(separatorIndex + 1).trim());
    }
  }
  return fields;
}

export function extractMessageIds(value: string): string[] {
  return value.match(/<[^<>\s]+>/g) ?? [];
}

/** 优先网页退订；mailto 退订由界面转为写信窗口 */
function parseUnsubscribeUrl(value: string | undefined): string | null {
  const candidates = (value?.match(/<[^<>]+>/g) ?? []).map((candidate) => candidate.slice(1, -1).trim());
  return (
    candidates.find((candidate) => /^https?:\/\//i.test(candidate)) ??
    candidates.find((candidate) => /^mailto:/i.test(candidate)) ??
    null
  );
}

function toTimestamp(...candidates: Array<Date | string | undefined>): number {
  for (const candidate of candidates) {
    const timestamp = candidate ? new Date(candidate).getTime() : Number.NaN;
    if (Number.isFinite(timestamp)) {
      return timestamp;
    }
  }
  return Date.now();
}

export function toMessageFlags(flags: Set<string> | undefined): MessageFlags {
  const normalizedFlags = new Set([...(flags ?? [])].map((flag) => flag.toLowerCase()));
  return {
    isRead: normalizedFlags.has('\\seen'),
    isStarred: normalizedFlags.has('\\flagged'),
    isAnswered: normalizedFlags.has('\\answered'),
    isForwarded: normalizedFlags.has('$forwarded'),
    isDraft: normalizedFlags.has('\\draft'),
  };
}

export function toMessageHeader(message: FetchMessageObject): MessageHeader {
  const { envelope } = message;
  const headers = parseRawHeaders(message.headers);
  const [inReplyTo = ''] = extractMessageIds(envelope?.inReplyTo ?? '');
  const [sender] = envelope?.from ?? envelope?.sender ?? [];
  const { segments, attachments } = parseBodyStructure(message.bodyStructure);
  return {
    uid: message.uid,
    messageIdHeader: envelope?.messageId?.trim() ?? '',
    inReplyTo,
    references: extractMessageIds(headers.get('references') ?? '').slice(0, MAX_REFERENCES),
    subject: envelope ? (envelope.subject?.trim().slice(0, MAX_SUBJECT_LENGTH) ?? '') : UNREADABLE_SUBJECT,
    from: sender ? toAddress(sender) : null,
    to: toAddressList(envelope?.to),
    cc: toAddressList(envelope?.cc),
    bcc: toAddressList(envelope?.bcc),
    replyTo: toAddressList(envelope?.replyTo),
    receivedAt: toTimestamp(message.internalDate, envelope?.date),
    sizeBytes: message.size ?? 0,
    bodySegments: segments,
    attachments,
    unsubscribeUrl: parseUnsubscribeUrl(headers.get('list-unsubscribe')),
    isUnreadable: envelope === undefined,
    ...toMessageFlags(message.flags),
  };
}

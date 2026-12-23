import type { FetchMessageObject, ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import type { BodyPartDescriptor, BodySegment, MessageBody, MessageRecord } from '../../models/message-record.ts';
import { escapeHtml, htmlToPlainText } from '../text/html-text.ts';
import { createSnippet } from '../text/snippet.ts';
import { decodeCharset, decodeTransferEncoding, sniffHtmlCharset, unwrapFlowedText } from './content-decoder.ts';
import { fetchTolerantly } from './tolerant-fetch.ts';

type BodyKind = 'html' | 'text';
type PartContents = Map<string, Buffer>;

function decodePart(part: BodyPartDescriptor, kind: BodyKind, contents: PartContents): string {
  const encodedContent = contents.get(part.part.toLowerCase());
  if (!encodedContent) {
    return '';
  }
  const content = decodeTransferEncoding(encodedContent, part.encoding);
  const charset = part.charset || (kind === 'html' ? (sniffHtmlCharset(content) ?? '') : '');
  const text = decodeCharset(content, charset);
  return kind === 'text' && part.isFlowed ? unwrapFlowedText(text, part.isDelSp) : text;
}

function indexPartsByUid(fetchedMessages: FetchMessageObject[]): Map<number, PartContents> {
  return new Map(fetchedMessages.map((message) => [message.uid, message.bodyParts ?? new Map<string, Buffer>()]));
}

/** 按“分段号 + 类型”分组，同组邮件合并为一条 FETCH，200 封邮件只需要几次往返 */
function groupByFirstPart(messages: MessageRecord[], kind: BodyKind): Map<string, MessageRecord[]> {
  const groups = new Map<string, MessageRecord[]>();
  for (const message of messages) {
    const part = findSnippetPart(message, kind);
    if (part) {
      const group = groups.get(part.part) ?? [];
      group.push(message);
      groups.set(part.part, group);
    }
  }
  return groups;
}

function findSnippetPart(message: MessageRecord, kind: BodyKind): BodyPartDescriptor | null {
  return message.bodySegments.find((segment) => (segment[kind]?.sizeBytes ?? 0) > 0)?.[kind] ?? null;
}

/**
 * 只抓取正文开头生成预览。优先体积小的纯文本；
 * 纯文本缺失或只有占位空白时，再退回 HTML 提取。
 */
export async function loadSnippets(client: ImapFlow, messages: MessageRecord[]): Promise<Map<number, string>> {
  const snippets = new Map<number, string>(messages.map((message) => [message.id, '']));
  for (const kind of ['text', 'html'] as const) {
    const pendingMessages = messages.filter((message) => snippets.get(message.id) === '');
    const maxLength = kind === 'text' ? MAIL_POLICY.snippet.plainTextBytes : MAIL_POLICY.snippet.htmlBytes;
    for (const [part, group] of groupByFirstPart(pendingMessages, kind)) {
      const query = { uid: true, bodyParts: [{ key: part, start: 0, maxLength }] };
      const uids = group.map((message) => message.uid);
      const contentsByUid = indexPartsByUid(await fetchTolerantly(client, uids, query, { byUid: true }));
      for (const message of group) {
        const descriptor = findSnippetPart(message, kind);
        const contents = contentsByUid.get(message.uid);
        if (descriptor && contents) {
          const text = decodePart(descriptor, kind, contents);
          snippets.set(message.id, createSnippet(kind === 'html' ? htmlToPlainText(text) : text));
        }
      }
    }
  }
  return snippets;
}

function renderSegmentAsHtml(segment: BodySegment, contents: PartContents): string {
  if (segment.html) {
    return decodePart(segment.html, 'html', contents);
  }
  return segment.text
    ? `<div style="white-space:pre-wrap">${escapeHtml(decodePart(segment.text, 'text', contents))}</div>`
    : '';
}

function assembleBody(segments: BodySegment[], contents: PartContents): MessageBody {
  const hasHtml = segments.some((segment) => segment.html !== null);
  const hasCompleteText = segments.length > 0 && segments.every((segment) => segment.text !== null);
  return {
    html: hasHtml ? segments.map((segment) => renderSegmentAsHtml(segment, contents)).join('\n') : null,
    text: hasCompleteText
      ? segments.map((segment) => (segment.text ? decodePart(segment.text, 'text', contents) : '')).join('\n')
      : null,
  };
}

/** 邮件已在服务器上消失时返回 null */
export async function loadBody(client: ImapFlow, message: MessageRecord): Promise<MessageBody | null> {
  const parts = message.bodySegments.flatMap(({ html, text }) => [html?.part, text?.part]).filter((part) => part !== undefined);
  if (parts.length === 0) {
    return { html: null, text: '' };
  }
  const query = { uid: true, bodyParts: [...new Set(parts)] };
  const fetchedMessage = await client.fetchOne(String(message.uid), query, { uid: true });
  return fetchedMessage ? assembleBody(message.bodySegments, fetchedMessage.bodyParts ?? new Map()) : null;
}

/** 供搜索索引与摘要使用的纯文本 */
export function toSearchableText(body: MessageBody): string {
  return body.text?.trim() ? body.text : htmlToPlainText(body.html ?? '');
}

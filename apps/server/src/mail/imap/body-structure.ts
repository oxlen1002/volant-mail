import type { MessageStructureObject } from 'imapflow';
import type { AttachmentDescriptor, BodyPartDescriptor, BodySegment } from '../../models/message-record.ts';
import { sanitizeFileName } from '../../utils/file-name.ts';

export interface ParsedBodyStructure {
  segments: BodySegment[];
  attachments: AttachmentDescriptor[];
}

/** 会议邀请通常带两份相同的日程：一份作为正文的另一种表示，一份作为附件 */
interface ParsedBranch extends ParsedBodyStructure {
  calendarAlternatives: AttachmentDescriptor[];
}

const CALENDAR_TYPES = new Set(['text/calendar', 'application/ics']);
const CALENDAR_ALTERNATIVE_NAME = '日程邀请.ics';

/** 数字签名对阅读没有帮助，展示出来只会让人误以为有附件 */
const SIGNATURE_TYPES = new Set([
  'application/pkcs7-signature',
  'application/x-pkcs7-signature',
  'application/pgp-signature',
]);

const DEFAULT_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/calendar': 'ics',
  'message/rfc822': 'eml',
  'message/delivery-status': 'txt',
};

/** base64 每 57 字节原文占 78 字节（含换行），据此还原真实大小 */
const BASE64_DECODED_RATIO = 57 / 78;

function estimateDecodedSize(node: MessageStructureObject): number {
  const encodedSize = node.size ?? 0;
  return node.encoding?.toLowerCase() === 'base64' ? Math.round(encodedSize * BASE64_DECODED_RATIO) : encodedSize;
}

function getDeclaredFileName(node: MessageStructureObject): string {
  return (node.dispositionParameters?.filename ?? node.parameters?.name ?? '').trim();
}

function resolveFileName(node: MessageStructureObject): string {
  const fallbackName = `附件-${node.part ?? '1'}.${DEFAULT_EXTENSIONS[node.type] ?? 'bin'}`;
  const declaredName = getDeclaredFileName(node);
  if (!declaredName && node.type === 'message/rfc822' && node.envelope?.subject) {
    return sanitizeFileName(`${node.envelope.subject.replaceAll('/', '_').slice(0, 80)}.eml`, fallbackName);
  }
  return sanitizeFileName(declaredName, fallbackName);
}

function isReadableText(node: MessageStructureObject): boolean {
  return (
    (node.type === 'text/plain' || node.type === 'text/html') &&
    node.disposition !== 'attachment' &&
    getDeclaredFileName(node) === ''
  );
}

function toBodyPart(node: MessageStructureObject): BodyPartDescriptor {
  return {
    part: node.part ?? '1',
    encoding: node.encoding ?? '7bit',
    charset: node.parameters?.charset ?? '',
    sizeBytes: node.size ?? 0,
    isFlowed: node.parameters?.format?.toLowerCase() === 'flowed',
    isDelSp: node.parameters?.delsp?.toLowerCase() === 'yes',
  };
}

function toAttachment(node: MessageStructureObject, isInsideRelated: boolean): AttachmentDescriptor {
  const contentId = node.id ? node.id.replace(/^<|>$/g, '') : null;
  return {
    part: node.part ?? '1',
    fileName: resolveFileName(node),
    contentType: node.type,
    sizeBytes: estimateDecodedSize(node),
    contentId,
    isInline:
      contentId !== null && node.type.startsWith('image/') && (isInsideRelated || node.disposition === 'inline'),
  };
}

function isCalendar({ contentType, fileName }: AttachmentDescriptor): boolean {
  return CALENDAR_TYPES.has(contentType) || fileName.toLowerCase().endsWith('.ics');
}

function parseAlternatives(node: MessageStructureObject, isInsideRelated: boolean): ParsedBranch {
  const branches = (node.childNodes ?? []).map((child) => parseNode(child, isInsideRelated));
  const pickPart = (kind: 'html' | 'text'): BodyPartDescriptor | null =>
    branches.flatMap((branch) => branch.segments).find((segment) => segment[kind])?.[kind] ?? null;
  const htmlBranch = branches.find((branch) => branch.segments.some((segment) => segment.html));
  // HTML 分支自身可能含多段，此时以它为准，避免丢失后半部分
  const segments =
    htmlBranch && htmlBranch.segments.length > 1
      ? htmlBranch.segments
      : [{ html: pickPart('html'), text: pickPart('text') }].filter((segment) => segment.html || segment.text);
  const attachments = branches.flatMap((branch) => branch.attachments);
  return {
    segments,
    attachments: attachments.filter((attachment) => !isCalendar(attachment)),
    calendarAlternatives: [
      ...branches.flatMap((branch) => branch.calendarAlternatives),
      ...attachments.filter(isCalendar).map((attachment) => ({ ...attachment, fileName: CALENDAR_ALTERNATIVE_NAME })),
    ],
  };
}

function parseNode(node: MessageStructureObject, isInsideRelated: boolean): ParsedBranch {
  // 作为附件转发的整封邮件不能展开，否则它的正文会混入当前邮件
  const isContainer = node.type.startsWith('multipart/') && node.childNodes !== undefined;
  if (isContainer) {
    if (node.type === 'multipart/alternative') {
      return parseAlternatives(node, isInsideRelated);
    }
    const branches = (node.childNodes ?? []).map((child) =>
      parseNode(child, isInsideRelated || node.type === 'multipart/related'),
    );
    return {
      segments: branches.flatMap((branch) => branch.segments),
      attachments: branches.flatMap((branch) => branch.attachments),
      calendarAlternatives: branches.flatMap((branch) => branch.calendarAlternatives),
    };
  }
  if (SIGNATURE_TYPES.has(node.type)) {
    return { segments: [], attachments: [], calendarAlternatives: [] };
  }
  if (isReadableText(node)) {
    const part = toBodyPart(node);
    const segment: BodySegment =
      node.type === 'text/html' ? { html: part, text: null } : { html: null, text: part };
    return { segments: [segment], attachments: [], calendarAlternatives: [] };
  }
  return { segments: [], attachments: [toAttachment(node, isInsideRelated)], calendarAlternatives: [] };
}

export function parseBodyStructure(root: MessageStructureObject | undefined): ParsedBodyStructure {
  if (!root) {
    return { segments: [], attachments: [] };
  }
  const { segments, attachments, calendarAlternatives } = parseNode(root, false);
  // 只有对方没有附上日程文件时，才需要把正文里的那一份拿出来
  return { segments, attachments: attachments.some(isCalendar) ? attachments : [...attachments, ...calendarAlternatives.slice(0, 1)] };
}

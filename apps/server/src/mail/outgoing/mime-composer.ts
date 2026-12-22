import { randomUUID } from 'node:crypto';
import { extractDomain } from '@volant/shared/providers';
import type { MailAddress } from '@volant/shared/contracts';
import MailComposer from 'nodemailer/lib/mail-composer';
import { buildPlainText } from './plain-text-builder.ts';
import type { DeliveryEnvelope } from './smtp-session.ts';

export interface OutgoingAttachment {
  fileName: string;
  contentType: string;
  filePath: string;
  isInline: boolean;
  contentId: string;
}

export interface OutgoingMail {
  from: MailAddress;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  bodyHtml: string;
  inReplyTo: string;
  references: string[];
  attachments: OutgoingAttachment[];
}

export interface ComposedMail {
  /** 实际投递的内容，不含密送名单 */
  raw: Buffer;
  /** 保留密送名单的副本：用于存入“已发送”，以及由 Graph 按邮件头投递 */
  archiveCopy: Buffer;
  messageIdHeader: string;
  envelope: DeliveryEnvelope;
}

const NON_ASCII = /[^\u0000-\u007f]/;

/** 只设置中性的基础排版，收件人用任何客户端打开都不会走样 */
function wrapHtmlDocument(bodyHtml: string): string {
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>',
    '<div style="font-family:-apple-system,\'Segoe UI\',\'PingFang SC\',\'Microsoft YaHei\',sans-serif;font-size:14px;line-height:1.7">',
    bodyHtml,
    '</div></body></html>',
  ].join('');
}

/** 相同的 MIME 节点生成两份字节，确保存档与实际寄出的邮件一致 */
export async function composeMail(mail: OutgoingMail): Promise<ComposedMail> {
  const messageIdHeader = `<${randomUUID()}@${extractDomain(mail.from.address)}>`;
  // 编辑时插入后又删掉的图片不应随信寄出
  const attachments = mail.attachments.filter(
    (attachment) => !attachment.isInline || mail.bodyHtml.includes(`cid:${attachment.contentId}`),
  );
  const node = new MailComposer({
    from: mail.from,
    to: mail.to,
    cc: mail.cc,
    bcc: mail.bcc,
    subject: mail.subject,
    messageId: messageIdHeader,
    date: new Date(),
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references.length > 0 ? { references: mail.references } : {}),
    html: wrapHtmlDocument(mail.bodyHtml),
    text: buildPlainText(mail.bodyHtml),
    // 中文用 base64 体积约为 quoted-printable 的一半
    textEncoding: 'B',
    ...(NON_ASCII.test(mail.bodyHtml) ? { encoding: 'base64' } : {}),
    disableUrlAccess: true,
    attachments: attachments.map((attachment) => ({
      filename: attachment.fileName,
      contentType: attachment.contentType,
      path: attachment.filePath,
      ...(attachment.isInline ? { cid: attachment.contentId, contentDisposition: 'inline' as const } : {}),
    })),
  }).compile();

  const raw = await node.build();
  node.keepBcc = true;
  const archiveCopy = mail.bcc.length > 0 ? await node.build() : raw;
  return {
    raw,
    archiveCopy,
    messageIdHeader,
    envelope: {
      from: mail.from.address,
      to: [...new Set([...mail.to, ...mail.cc, ...mail.bcc].map((recipient) => recipient.address))],
    },
  };
}

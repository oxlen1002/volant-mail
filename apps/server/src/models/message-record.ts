import type { FolderRole, MailAddress } from '@volant/shared/contracts';

/** 正文分段的位置与解码方式，来自 BODYSTRUCTURE */
export interface BodyPartDescriptor {
  part: string;
  encoding: string;
  charset: string;
  sizeBytes: number;
  isFlowed: boolean;
  isDelSp: boolean;
}

/**
 * 正文的一段。多数邮件只有一段；iPhone 等客户端会把文字拆到多个附件之间，需要依次拼接。
 * 同一段的 html 与 text 是同一内容的两种写法，阅读时优先 html。
 */
export interface BodySegment {
  html: BodyPartDescriptor | null;
  text: BodyPartDescriptor | null;
}

export interface AttachmentDescriptor {
  part: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  contentId: string | null;
  isInline: boolean;
}

export interface MessageFlags {
  isRead: boolean;
  isStarred: boolean;
  isAnswered: boolean;
  isForwarded: boolean;
  isDraft: boolean;
}

/** 从 IMAP 解析出的邮件头，尚未入库 */
export interface MessageHeader extends MessageFlags {
  uid: number;
  messageIdHeader: string;
  inReplyTo: string;
  references: string[];
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  receivedAt: number;
  sizeBytes: number;
  bodySegments: BodySegment[];
  attachments: AttachmentDescriptor[];
  unsubscribeUrl: string | null;
  /** 服务器读不出这封邮件，其余字段只是占位；之后会定期重试 */
  isUnreadable: boolean;
}

export interface MessageRecord extends MessageFlags {
  id: number;
  accountId: string;
  folderId: number;
  folderRole: FolderRole | null;
  uid: number;
  messageIdHeader: string;
  references: string[];
  threadKey: string;
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  snippet: string | null;
  receivedAt: number;
  sizeBytes: number;
  hasAttachments: boolean;
  bodySegments: BodySegment[];
  unsubscribeUrl: string | null;
  isUnreadable: boolean;
}

export interface MessageBody {
  html: string | null;
  text: string | null;
}

export interface AttachmentRecord extends AttachmentDescriptor {
  id: number;
  messageId: number;
}

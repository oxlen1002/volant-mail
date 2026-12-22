import type { DraftMode, DraftStatus, FailureInfo, MailAddress } from '@volant/shared/contracts';

export interface DraftRecord {
  id: string;
  accountId: string;
  mode: DraftMode;
  sourceMessageId: number | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  bodyHtml: string;
  /** 回复时写入 In-Reply-To / References，保证对方客户端能正确归组 */
  inReplyTo: string;
  references: string[];
  status: DraftStatus;
  sendAt: number | null;
  failure: FailureInfo | null;
  updatedAt: number;
}

export interface DraftAttachmentRecord {
  id: string;
  draftId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  isInline: boolean;
  contentId: string;
  /** 相对于数据目录的存储路径 */
  storagePath: string;
}

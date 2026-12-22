import { Type, type Static } from 'typebox';
import { LIMITS } from '../limits.ts';
import type { FailureInfo } from './api-envelope.ts';
import { MailAddressSchema, type MailAddress } from './common.ts';

export const DraftModeSchema = Type.Union([
  Type.Literal('new'),
  Type.Literal('reply'),
  Type.Literal('reply-all'),
  Type.Literal('forward'),
  /** 继续编辑服务器草稿箱里的邮件 */
  Type.Literal('edit'),
]);
export type DraftMode = Static<typeof DraftModeSchema>;

export const CreateDraftBodySchema = Type.Object({
  mode: DraftModeSchema,
  accountId: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
  sourceMessageId: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  /** 从 mailto 或联系人直接写信时预填 */
  to: Type.Optional(Type.Array(MailAddressSchema, { maxItems: LIMITS.recipientsPerField })),
});
export type CreateDraftBody = Static<typeof CreateDraftBodySchema>;

const RecipientListSchema = Type.Array(MailAddressSchema, { maxItems: LIMITS.recipientsPerField });

export const UpdateDraftBodySchema = Type.Partial(
  Type.Object({
    accountId: Type.String({ minLength: 1, maxLength: 64 }),
    to: RecipientListSchema,
    cc: RecipientListSchema,
    bcc: RecipientListSchema,
    subject: Type.String({ maxLength: LIMITS.subjectLength }),
    bodyHtml: Type.String({ maxLength: LIMITS.bodyLength }),
  }),
);
export type UpdateDraftBody = Static<typeof UpdateDraftBodySchema>;

export const DraftAttachmentParamsSchema = Type.Object({
  id: Type.String({ minLength: 1, maxLength: 64 }),
  attachmentId: Type.String({ minLength: 1, maxLength: 64 }),
});

export const UploadAttachmentQuerySchema = Type.Object({ inline: Type.Optional(Type.Boolean()) });

/** editing：编辑中；queued：等待撤销期结束；sending：正在投递；failed：投递失败，可重试 */
export type DraftStatus = 'editing' | 'queued' | 'sending' | 'failed';

export interface DraftAttachmentDto {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  isInline: boolean;
  contentId: string;
}

export interface DraftDto {
  id: string;
  accountId: string;
  mode: DraftMode;
  sourceMessageId: number | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  bodyHtml: string;
  attachments: DraftAttachmentDto[];
  status: DraftStatus;
  sendAt: number | null;
  failure: FailureInfo | null;
  updatedAt: number;
}

export interface ContactDto {
  name: string;
  address: string;
}

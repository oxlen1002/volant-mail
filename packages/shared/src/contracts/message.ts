import { Type, type Static } from 'typebox';
import { LIMITS } from '../limits.ts';
import type { MailAddress } from './common.ts';
import type { FolderRole } from './folder.ts';

const MESSAGE_SCOPES = [
  'inbox',
  'unread',
  'starred',
  'sent',
  'drafts',
  'archive',
  'junk',
  'trash',
  'all-mail',
  'folder',
] as const;
/** 除 folder 外均为跨账户的聚合视图 */
export type MessageScope = (typeof MESSAGE_SCOPES)[number];

const MESSAGE_FILTERS = ['all', 'unread', 'starred', 'attachments'] as const;
export type MessageFilter = (typeof MESSAGE_FILTERS)[number];

export const ListMessagesQuerySchema = Type.Object({
  scope: Type.Enum(MESSAGE_SCOPES),
  folderId: Type.Optional(Type.Integer({ minimum: 1 })),
  accountId: Type.Optional(Type.String({ maxLength: 64 })),
  filter: Type.Optional(Type.Enum(MESSAGE_FILTERS)),
  search: Type.Optional(Type.String({ maxLength: 200 })),
  cursor: Type.Optional(Type.String({ maxLength: 64 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: LIMITS.messagePageSize })),
});
export type ListMessagesQuery = Static<typeof ListMessagesQuerySchema>;

/** 指明一个列表视图；刷新、加载更早、全部已读都以视图为单位 */
export const MessageViewSchema = Type.Pick(ListMessagesQuerySchema, ['scope', 'folderId', 'accountId']);
export type MessageView = Static<typeof MessageViewSchema>;

export const RemoteSearchBodySchema = Type.Object({
  search: Type.String({ minLength: 1, maxLength: 200 }),
  scope: ListMessagesQuerySchema.properties.scope,
  folderId: Type.Optional(Type.Integer({ minimum: 1 })),
  accountId: Type.Optional(Type.String({ maxLength: 64 })),
});
export type RemoteSearchBody = Static<typeof RemoteSearchBodySchema>;

const MessageIdsSchema = Type.Array(Type.Integer({ minimum: 1 }), {
  minItems: 1,
  maxItems: LIMITS.messagesPerBatch,
  uniqueItems: true,
});

export const UpdateFlagsBodySchema = Type.Object({
  messageIds: MessageIdsSchema,
  isRead: Type.Optional(Type.Boolean()),
  isStarred: Type.Optional(Type.Boolean()),
});
export type UpdateFlagsBody = Static<typeof UpdateFlagsBodySchema>;

/** 目标可以是角色（由各账户解析到自己的文件夹），也可以是同账户内的具体文件夹 */
export const MoveMessagesBodySchema = Type.Object({
  messageIds: MessageIdsSchema,
  target: Type.Union([
    Type.Object({
      kind: Type.Literal('role'),
      role: Type.Union([
        Type.Literal('inbox'),
        Type.Literal('archive'),
        Type.Literal('junk'),
        Type.Literal('trash'),
      ]),
    }),
    Type.Object({ kind: Type.Literal('folder'), folderId: Type.Integer({ minimum: 1 }) }),
  ]),
});
export type MoveMessagesBody = Static<typeof MoveMessagesBodySchema>;

export const DeleteMessagesBodySchema = Type.Object({ messageIds: MessageIdsSchema });
export type DeleteMessagesBody = Static<typeof DeleteMessagesBodySchema>;

export interface MessageSummaryDto {
  id: number;
  accountId: string;
  folderId: number;
  folderRole: FolderRole | null;
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  snippet: string;
  receivedAt: number;
  sizeBytes: number;
  isRead: boolean;
  isStarred: boolean;
  isAnswered: boolean;
  isForwarded: boolean;
  isDraft: boolean;
  hasAttachments: boolean;
}

export interface MessagePageDto {
  items: MessageSummaryDto[];
  nextCursor: string | null;
  /** 本地已到底，但服务器上还有更早的邮件 */
  hasOlderOnServer: boolean;
}

export interface AttachmentDto {
  id: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  isInline: boolean;
  contentId: string | null;
}

export interface MessageDetailDto extends MessageSummaryDto {
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  bodyHtml: string | null;
  bodyText: string | null;
  attachments: AttachmentDto[];
  /** 发件人已被信任，直接加载远程图片 */
  isSenderTrusted: boolean;
  unsubscribeUrl: string | null;
  /** 服务器读不出这封邮件，显示的只是占位；恢复后会换成真正的内容 */
  isUnreadable: boolean;
}

/** 服务器搜索的命中结果。命中可能发生在尚未缓存的正文里，因此直接返回列表而不是让界面重新本地搜索 */
export interface RemoteSearchResultDto {
  items: MessageSummaryDto[];
}

/** 可撤销的批量操作；batchId 用于在宽限期内撤回 */
export interface OperationReceiptDto {
  batchId: string;
  affectedCount: number;
  undoUntil: number;
}

import type { AttachmentDto, MessageDetailDto, MessageSummaryDto } from '@volant/shared/contracts';
import type { AttachmentRecord, MessageBody, MessageRecord } from '../models/message-record.ts';

export function toMessageSummaryDto(message: MessageRecord): MessageSummaryDto {
  return {
    id: message.id,
    accountId: message.accountId,
    folderId: message.folderId,
    folderRole: message.folderRole,
    subject: message.subject,
    from: message.from,
    to: message.to,
    snippet: message.snippet ?? '',
    receivedAt: message.receivedAt,
    sizeBytes: message.sizeBytes,
    isRead: message.isRead,
    isStarred: message.isStarred,
    isAnswered: message.isAnswered,
    isForwarded: message.isForwarded,
    isDraft: message.isDraft,
    hasAttachments: message.hasAttachments,
  };
}

function toAttachmentDto(attachment: AttachmentRecord): AttachmentDto {
  return {
    id: attachment.id,
    fileName: attachment.fileName,
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
    isInline: attachment.isInline,
    contentId: attachment.contentId,
  };
}

export function toMessageDetailDto(
  message: MessageRecord,
  body: MessageBody,
  attachments: AttachmentRecord[],
  isSenderTrusted: boolean,
): MessageDetailDto {
  return {
    ...toMessageSummaryDto(message),
    cc: message.cc,
    bcc: message.bcc,
    replyTo: message.replyTo,
    bodyHtml: body.html,
    bodyText: body.text,
    attachments: attachments.map(toAttachmentDto),
    isSenderTrusted,
    unsubscribeUrl: message.unsubscribeUrl,
    isUnreadable: message.isUnreadable,
  };
}

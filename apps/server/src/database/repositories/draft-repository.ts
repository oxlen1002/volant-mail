import type { DraftMode, DraftStatus, FailureInfo, MailAddress } from '@volant/shared/contracts';
import type { DraftAttachmentRecord, DraftRecord } from '../../models/draft-record.ts';
import { type Database, fromFlag, toFlag } from '../database.ts';

interface DraftRow {
  id: string;
  account_id: string;
  mode: string;
  source_message_id: number | null;
  to_json: string;
  cc_json: string;
  bcc_json: string;
  subject: string;
  body_html: string;
  in_reply_to: string;
  references_json: string;
  status: string;
  send_at: number | null;
  failure_json: string | null;
  updated_at: number;
}

interface DraftAttachmentRow {
  id: string;
  draft_id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  is_inline: number;
  content_id: string;
  storage_path: string;
}

function toDraftRecord(row: DraftRow): DraftRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    mode: row.mode as DraftMode,
    sourceMessageId: row.source_message_id,
    to: JSON.parse(row.to_json) as MailAddress[],
    cc: JSON.parse(row.cc_json) as MailAddress[],
    bcc: JSON.parse(row.bcc_json) as MailAddress[],
    subject: row.subject,
    bodyHtml: row.body_html,
    inReplyTo: row.in_reply_to,
    references: JSON.parse(row.references_json) as string[],
    status: row.status as DraftStatus,
    sendAt: row.send_at,
    failure: row.failure_json ? (JSON.parse(row.failure_json) as FailureInfo) : null,
    updatedAt: row.updated_at,
  };
}

function toAttachmentRecord(row: DraftAttachmentRow): DraftAttachmentRecord {
  return {
    id: row.id,
    draftId: row.draft_id,
    fileName: row.file_name,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    isInline: fromFlag(row.is_inline),
    contentId: row.content_id,
    storagePath: row.storage_path,
  };
}

export class DraftRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  list(): DraftRecord[] {
    return this.#database.all<DraftRow>('SELECT * FROM drafts ORDER BY updated_at DESC').map(toDraftRecord);
  }

  listByStatus(status: DraftStatus): DraftRecord[] {
    return this.#database
      .all<DraftRow>('SELECT * FROM drafts WHERE status = :status ORDER BY send_at', { status })
      .map(toDraftRecord);
  }

  findById(draftId: string): DraftRecord | null {
    const row = this.#database.get<DraftRow>('SELECT * FROM drafts WHERE id = :draftId', { draftId });
    return row ? toDraftRecord(row) : null;
  }

  /** 新建与更新共用同一入口，避免两份字段列表逐渐不一致 */
  save(draft: DraftRecord): void {
    this.#database.run(
      `INSERT INTO drafts (
         id, account_id, mode, source_message_id, to_json, cc_json, bcc_json, subject, body_html,
         in_reply_to, references_json, status, send_at, failure_json, updated_at
       ) VALUES (
         :id, :accountId, :mode, :sourceMessageId, :toJson, :ccJson, :bccJson, :subject, :bodyHtml,
         :inReplyTo, :referencesJson, :status, :sendAt, :failureJson, :updatedAt
       ) ON CONFLICT (id) DO UPDATE SET
         account_id = excluded.account_id, to_json = excluded.to_json, cc_json = excluded.cc_json,
         bcc_json = excluded.bcc_json, subject = excluded.subject, body_html = excluded.body_html,
         status = excluded.status, send_at = excluded.send_at, failure_json = excluded.failure_json,
         updated_at = excluded.updated_at`,
      {
        id: draft.id,
        accountId: draft.accountId,
        mode: draft.mode,
        sourceMessageId: draft.sourceMessageId,
        toJson: JSON.stringify(draft.to),
        ccJson: JSON.stringify(draft.cc),
        bccJson: JSON.stringify(draft.bcc),
        subject: draft.subject,
        bodyHtml: draft.bodyHtml,
        inReplyTo: draft.inReplyTo,
        referencesJson: JSON.stringify(draft.references),
        status: draft.status,
        sendAt: draft.sendAt,
        failureJson: draft.failure ? JSON.stringify(draft.failure) : null,
        updatedAt: draft.updatedAt,
      },
    );
  }

  delete(draftId: string): void {
    this.#database.run('DELETE FROM drafts WHERE id = :draftId', { draftId });
  }

  listAttachments(draftId: string): DraftAttachmentRecord[] {
    return this.#database
      .all<DraftAttachmentRow>('SELECT * FROM draft_attachments WHERE draft_id = :draftId ORDER BY rowid', { draftId })
      .map(toAttachmentRecord);
  }

  findAttachment(draftId: string, attachmentId: string): DraftAttachmentRecord | null {
    const row = this.#database.get<DraftAttachmentRow>(
      'SELECT * FROM draft_attachments WHERE id = :attachmentId AND draft_id = :draftId',
      { attachmentId, draftId },
    );
    return row ? toAttachmentRecord(row) : null;
  }

  insertAttachment(attachment: DraftAttachmentRecord): void {
    this.#database.run(
      `INSERT INTO draft_attachments (id, draft_id, file_name, content_type, size_bytes, is_inline, content_id, storage_path)
       VALUES (:id, :draftId, :fileName, :contentType, :sizeBytes, :isInline, :contentId, :storagePath)`,
      {
        id: attachment.id,
        draftId: attachment.draftId,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        isInline: toFlag(attachment.isInline),
        contentId: attachment.contentId,
        storagePath: attachment.storagePath,
      },
    );
  }

  deleteAttachment(attachmentId: string): void {
    this.#database.run('DELETE FROM draft_attachments WHERE id = :attachmentId', { attachmentId });
  }
}

import type { FolderRole, MailAddress, MessageFilter, MessageScope } from '@volant/shared/contracts';
import type {
  AttachmentRecord,
  BodySegment,
  MessageBody,
  MessageFlags,
  MessageHeader,
  MessageRecord,
} from '../../models/message-record.ts';
import { type SearchCriteria, segmentForIndex, toLikePattern } from '../../utils/search-text.ts';
import { type Database, fromFlag, type SqlParameters, toFlag } from '../database.ts';

const MAX_INDEXED_BODY_LENGTH = 100_000;
const MAX_THREAD_MESSAGES = 100;

interface MessageRow {
  id: number;
  account_id: string;
  folder_id: number;
  folder_role: string | null;
  uid: number;
  message_id_header: string;
  references_json: string;
  thread_key: string;
  subject: string;
  from_name: string;
  from_address: string;
  to_json: string;
  cc_json: string;
  bcc_json: string;
  reply_to_json: string;
  snippet: string | null;
  received_at: number;
  size_bytes: number;
  is_read: number;
  is_starred: number;
  is_answered: number;
  is_forwarded: number;
  is_draft: number;
  has_attachments: number;
  body_segments_json: string;
  unsubscribe_url: string | null;
  is_unreadable: number;
}

interface AttachmentRow {
  id: number;
  message_id: number;
  part: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  content_id: string | null;
  is_inline: number;
}

export interface MessageListCriteria {
  scope: MessageScope;
  folderId: number | null;
  accountId: string | null;
  filter: MessageFilter;
  search: SearchCriteria | null;
  cursor: { receivedAt: number; id: number } | null;
  limit: number;
}

export interface CachedMessageState extends MessageFlags {
  id: number;
  uid: number;
  /** 已在本地移走或删除，正等待服务器执行 */
  isHidden: boolean;
  isUnreadable: boolean;
}

const SELECT_MESSAGE = 'SELECT m.*, f.role AS folder_role FROM messages m JOIN folders f ON f.id = m.folder_id';

const SCOPE_CONDITIONS: Record<MessageScope, string> = {
  inbox: "f.role = 'inbox'",
  unread: "m.is_read = 0 AND (f.role IS NULL OR f.role NOT IN ('junk', 'trash', 'drafts'))",
  starred: "m.is_starred = 1 AND (f.role IS NULL OR f.role NOT IN ('junk', 'trash'))",
  sent: "f.role = 'sent'",
  drafts: "f.role = 'drafts'",
  archive: "f.role IN ('archive', 'all')",
  junk: "f.role = 'junk'",
  trash: "f.role = 'trash'",
  'all-mail': "(f.role IS NULL OR f.role NOT IN ('junk', 'trash', 'drafts'))",
  folder: 'm.folder_id = :folderId',
};

const FILTER_CONDITIONS: Record<MessageFilter, string | null> = {
  all: null,
  unread: 'm.is_read = 0',
  starred: 'm.is_starred = 1',
  attachments: 'm.has_attachments = 1',
};

/** Gmail 的“所有邮件”“已加星标”会与收件箱重复，聚合视图里只保留真实文件夹中的那一份 */
const EXCLUDE_LABEL_DUPLICATES = `NOT (
  f.role IN ('all', 'flagged') AND m.message_id_header <> '' AND EXISTS (
    SELECT 1 FROM messages twin JOIN folders twin_folder ON twin_folder.id = twin.folder_id
    WHERE twin.account_id = m.account_id AND twin.message_id_header = m.message_id_header
      AND (twin_folder.role IS NULL OR twin_folder.role NOT IN ('all', 'flagged'))
  )
)`;

function measureBody(segments: BodySegment[]): number {
  return segments.reduce((total, { html, text }) => total + (html?.sizeBytes ?? 0) + (text?.sizeBytes ?? 0), 0);
}

function toMessageRecord(row: MessageRow): MessageRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    folderId: row.folder_id,
    folderRole: row.folder_role as FolderRole | null,
    uid: row.uid,
    messageIdHeader: row.message_id_header,
    references: JSON.parse(row.references_json) as string[],
    threadKey: row.thread_key,
    subject: row.subject,
    from: row.from_address || row.from_name ? { name: row.from_name, address: row.from_address } : null,
    to: JSON.parse(row.to_json) as MailAddress[],
    cc: JSON.parse(row.cc_json) as MailAddress[],
    bcc: JSON.parse(row.bcc_json) as MailAddress[],
    replyTo: JSON.parse(row.reply_to_json) as MailAddress[],
    snippet: row.snippet,
    receivedAt: row.received_at,
    sizeBytes: row.size_bytes,
    isRead: fromFlag(row.is_read),
    isStarred: fromFlag(row.is_starred),
    isAnswered: fromFlag(row.is_answered),
    isForwarded: fromFlag(row.is_forwarded),
    isDraft: fromFlag(row.is_draft),
    hasAttachments: fromFlag(row.has_attachments),
    bodySegments: JSON.parse(row.body_segments_json) as BodySegment[],
    unsubscribeUrl: row.unsubscribe_url,
    isUnreadable: fromFlag(row.is_unreadable),
  };
}

function toAttachmentRecord(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    messageId: row.message_id,
    part: row.part,
    fileName: row.file_name,
    contentType: row.content_type,
    sizeBytes: row.size_bytes,
    contentId: row.content_id,
    isInline: fromFlag(row.is_inline),
  };
}

function toCorrespondents(addresses: Array<MailAddress | null>): string {
  return segmentForIndex(
    addresses.map((address) => (address ? `${address.name} ${address.address}` : '')).join(' '),
  );
}

export class MessageRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  // ---------- 查询 ----------

  findById(messageId: number): MessageRecord | null {
    const row = this.#database.get<MessageRow>(`${SELECT_MESSAGE} WHERE m.id = :messageId`, { messageId });
    return row ? toMessageRecord(row) : null;
  }

  findByIds(messageIds: number[]): MessageRecord[] {
    return this.#database
      .all<MessageRow>(`${SELECT_MESSAGE} WHERE m.id IN (SELECT value FROM json_each(:messageIds))`, {
        messageIds: JSON.stringify(messageIds),
      })
      .map(toMessageRecord);
  }

  findByUids(folderId: number, uids: number[]): MessageRecord[] {
    return this.#database
      .all<MessageRow>(
        `${SELECT_MESSAGE}
         WHERE m.folder_id = :folderId AND m.pending_operation_id IS NULL
           AND m.uid IN (SELECT value FROM json_each(:uids))`,
        { folderId, uids: JSON.stringify(uids) },
      )
      .map(toMessageRecord);
  }

  listPage(criteria: MessageListCriteria): MessageRecord[] {
    const conditions = [...this.#buildListConditions(criteria)];
    const parameters: SqlParameters = { limit: criteria.limit };
    this.#bindListParameters(criteria, parameters);
    if (criteria.cursor) {
      conditions.push('(m.received_at, m.id) < (:cursorReceivedAt, :cursorId)');
      parameters.cursorReceivedAt = criteria.cursor.receivedAt;
      parameters.cursorId = criteria.cursor.id;
    }
    return this.#database
      .all<MessageRow>(
        `${SELECT_MESSAGE} WHERE ${conditions.join(' AND ')} ORDER BY m.received_at DESC, m.id DESC LIMIT :limit`,
        parameters,
      )
      .map(toMessageRecord);
  }

  listUnreadIds(criteria: Pick<MessageListCriteria, 'scope' | 'folderId' | 'accountId'>): number[] {
    const listCriteria: MessageListCriteria = { ...criteria, filter: 'unread', search: null, cursor: null, limit: 0 };
    const parameters: SqlParameters = {};
    this.#bindListParameters(listCriteria, parameters);
    return this.#database
      .all<{ id: number }>(
        `SELECT m.id FROM messages m JOIN folders f ON f.id = m.folder_id
         WHERE ${this.#buildListConditions(listCriteria).join(' AND ')}`,
        parameters,
      )
      .map((row) => row.id);
  }

  /**
   * 同一往来的全部邮件（含当前这封），按时间正序，最多取最近的若干封。
   * 同一封邮件可能同时出现在多个文件夹里，只保留一份，并优先保留正在看的这一份。
   */
  listThread(message: MessageRecord): MessageRecord[] {
    if (!message.threadKey) {
      return [message];
    }
    const rows = this.#database.all<MessageRow>(
      `${SELECT_MESSAGE}
       WHERE m.thread_key = :threadKey AND m.account_id = :accountId
         AND (m.id = :messageId OR (m.pending_operation_id IS NULL AND (f.role IS NULL OR f.role NOT IN ('trash', 'junk', 'drafts'))))
       ORDER BY m.received_at DESC, m.id DESC LIMIT :limit`,
      { threadKey: message.threadKey, accountId: message.accountId, messageId: message.id, limit: MAX_THREAD_MESSAGES },
    );
    const seenMessageIds = new Set(message.messageIdHeader ? [message.messageIdHeader] : []);
    const thread: MessageRecord[] = [];
    for (const row of rows.reverse()) {
      const isDuplicate = row.id !== message.id && row.message_id_header !== '' && seenMessageIds.has(row.message_id_header);
      if (!isDuplicate) {
        seenMessageIds.add(row.message_id_header);
        thread.push(toMessageRecord(row));
      }
    }
    return thread;
  }

  listCachedStates(folderId: number, fromUid: number): CachedMessageState[] {
    return this.#database
      .all<
        Pick<MessageRow, 'id' | 'uid' | 'is_read' | 'is_starred' | 'is_answered' | 'is_forwarded' | 'is_draft'> & {
          is_hidden: number;
          is_unreadable: number;
        }
      >(
        `SELECT id, uid, is_read, is_starred, is_answered, is_forwarded, is_draft, is_unreadable,
           pending_operation_id IS NOT NULL AS is_hidden
         FROM messages WHERE folder_id = :folderId AND uid >= :fromUid`,
        { folderId, fromUid },
      )
      .map((row) => ({
        id: row.id,
        uid: row.uid,
        isRead: fromFlag(row.is_read),
        isStarred: fromFlag(row.is_starred),
        isAnswered: fromFlag(row.is_answered),
        isForwarded: fromFlag(row.is_forwarded),
        isDraft: fromFlag(row.is_draft),
        isHidden: fromFlag(row.is_hidden),
        isUnreadable: fromFlag(row.is_unreadable),
      }));
  }

  /** 本地缓存里最新一封的 UID；文件夹里没有邮件时为 null */
  findHighestUid(folderId: number): number | null {
    const row = this.#database.get<{ highest_uid: number | null }>(
      'SELECT MAX(uid) AS highest_uid FROM messages WHERE folder_id = :folderId',
      { folderId },
    );
    return row?.highest_uid ?? null;
  }

  filterUnknownUids(folderId: number, uids: number[]): number[] {
    const knownUids = new Set(
      this.#database
        .all<{ uid: number }>(
          'SELECT uid FROM messages WHERE folder_id = :folderId AND uid IN (SELECT value FROM json_each(:uids))',
          { folderId, uids: JSON.stringify(uids) },
        )
        .map((row) => row.uid),
    );
    return uids.filter((uid) => !knownUids.has(uid));
  }

  listWithoutSnippet(folderId: number, limit: number): MessageRecord[] {
    return this.#database
      .all<MessageRow>(
        `${SELECT_MESSAGE} WHERE m.folder_id = :folderId AND m.snippet IS NULL ORDER BY m.received_at DESC, m.id DESC LIMIT :limit`,
        { folderId, limit },
      )
      .map(toMessageRecord);
  }

  listBodyPrefetchCandidates(folderId: number, options: { count: number; maxBytes: number }): MessageRecord[] {
    return this.#database
      .all<MessageRow>(
        `${SELECT_MESSAGE}
         WHERE m.id IN (
           SELECT id FROM messages WHERE folder_id = :folderId AND pending_operation_id IS NULL
           ORDER BY received_at DESC LIMIT :count
         )
         AND NOT EXISTS (SELECT 1 FROM message_bodies b WHERE b.message_id = m.id)
         AND m.body_bytes <= :maxBytes
         ORDER BY m.received_at DESC`,
        { folderId, count: options.count, maxBytes: options.maxBytes },
      )
      .map(toMessageRecord);
  }

  // ---------- 写入 ----------

  /** 返回真正新增的邮件编号；重复同步同一封邮件不会产生副作用 */
  insertHeaders(accountId: string, folderId: number, headers: MessageHeader[]): number[] {
    return this.#database.transaction(() => {
      const insertedIds: number[] = [];
      for (const header of headers) {
        const messageId = this.#insertHeader(accountId, folderId, header);
        if (messageId !== null) {
          insertedIds.push(messageId);
        }
      }
      return insertedIds;
    });
  }

  updateServerFlags(messageId: number, flags: MessageFlags): void {
    this.#database.run(
      `UPDATE messages SET
         is_read = :isRead, is_starred = :isStarred, is_answered = :isAnswered,
         is_forwarded = :isForwarded, is_draft = :isDraft
       WHERE id = :messageId`,
      {
        messageId,
        isRead: toFlag(flags.isRead),
        isStarred: toFlag(flags.isStarred),
        isAnswered: toFlag(flags.isAnswered),
        isForwarded: toFlag(flags.isForwarded),
        isDraft: toFlag(flags.isDraft),
      },
    );
  }

  setFlag(messageIds: number[], flag: 'is_read' | 'is_starred' | 'is_answered' | 'is_forwarded', value: boolean): void {
    this.#database.run(
      `UPDATE messages SET ${flag} = :value WHERE id IN (SELECT value FROM json_each(:messageIds))`,
      { value: toFlag(value), messageIds: JSON.stringify(messageIds) },
    );
  }

  markReadThrough(folderId: number, throughUid: number): void {
    this.#database.run('UPDATE messages SET is_read = 1 WHERE folder_id = :folderId AND uid <= :throughUid AND is_read = 0', {
      folderId,
      throughUid,
    });
  }

  setSnippet(messageId: number, snippet: string): void {
    this.#database.run('UPDATE messages SET snippet = :snippet WHERE id = :messageId', { messageId, snippet });
  }

  deleteByIds(messageIds: number[]): void {
    this.#database.run('DELETE FROM messages WHERE id IN (SELECT value FROM json_each(:messageIds))', {
      messageIds: JSON.stringify(messageIds),
    });
  }

  deleteByFolder(folderId: number): void {
    this.#database.run('DELETE FROM messages WHERE folder_id = :folderId', { folderId });
  }

  /** 标记为“等待服务器执行”，列表立即隐藏，撤销时恢复 */
  assignPendingOperation(messageIds: number[], operationId: number): void {
    this.#database.run(
      `UPDATE messages SET pending_operation_id = :operationId
       WHERE id IN (SELECT value FROM json_each(:messageIds))`,
      { operationId, messageIds: JSON.stringify(messageIds) },
    );
  }

  listByPendingOperation(operationId: number): MessageRecord[] {
    return this.#database
      .all<MessageRow>(`${SELECT_MESSAGE} WHERE m.pending_operation_id = :operationId`, { operationId })
      .map(toMessageRecord);
  }

  releasePendingOperation(operationId: number): void {
    this.#database.run(
      'UPDATE messages SET pending_operation_id = NULL WHERE pending_operation_id = :operationId',
      { operationId },
    );
  }

  /** 服务器完成移动后，把本地记录迁移到目标文件夹；拿不到新 UID 的由目标文件夹下次同步补齐 */
  completeMove(operationId: number, targetFolderId: number, targetUidBySourceUid: Map<number, number>): void {
    this.#database.transaction(() => {
      const rows = this.#database.all<{ id: number; uid: number }>(
        'SELECT id, uid FROM messages WHERE pending_operation_id = :operationId',
        { operationId },
      );
      for (const row of rows) {
        const targetUid = targetUidBySourceUid.get(row.uid);
        if (targetUid === undefined) {
          this.deleteByIds([row.id]);
          continue;
        }
        const relocated = this.#database.run(
          `UPDATE OR IGNORE messages
           SET folder_id = :targetFolderId, uid = :targetUid, pending_operation_id = NULL
           WHERE id = :messageId`,
          { targetFolderId, targetUid, messageId: row.id },
        );
        if (relocated.changes === 0) {
          this.deleteByIds([row.id]);
        }
      }
    });
  }

  // ---------- 正文与附件 ----------

  findBody(messageId: number): MessageBody | null {
    return (
      this.#database.get<MessageBody>('SELECT html, text FROM message_bodies WHERE message_id = :messageId', {
        messageId,
      }) ?? null
    );
  }

  saveBody(message: MessageRecord, body: MessageBody, searchableText: string): void {
    this.#database.transaction(() => {
      const isStored = this.#database.run(
        `INSERT INTO message_bodies (message_id, html, text, fetched_at)
         SELECT id, :html, :text, :fetchedAt FROM messages WHERE id = :messageId
         ON CONFLICT (message_id) DO UPDATE SET html = excluded.html, text = excluded.text, fetched_at = excluded.fetched_at`,
        { messageId: message.id, html: body.html, text: body.text, fetchedAt: Date.now() },
      );
      // 抓取期间邮件可能已被删除，此时不应再写入索引
      if (isStored.changes > 0) {
        this.#writeSearchIndex(message.id, message, searchableText);
      }
    });
  }

  pruneBodies(maxStoredBodies: number): number {
    return this.#database.run(
      `DELETE FROM message_bodies WHERE message_id IN (
         SELECT message_id FROM message_bodies ORDER BY fetched_at DESC LIMIT -1 OFFSET :maxStoredBodies
       )`,
      { maxStoredBodies },
    ).changes;
  }

  clearBodies(): void {
    this.#database.run('DELETE FROM message_bodies');
  }

  listAttachments(messageId: number): AttachmentRecord[] {
    return this.#database
      .all<AttachmentRow>('SELECT * FROM message_attachments WHERE message_id = :messageId ORDER BY id', { messageId })
      .map(toAttachmentRecord);
  }

  /** 声明为内嵌却没有被正文引用的图片，必须作为普通附件展示，否则用户根本看不到 */
  exposeAttachments(messageId: number, attachmentIds: number[]): void {
    this.#database.transaction(() => {
      this.#database.run(
        'UPDATE message_attachments SET is_inline = 0 WHERE id IN (SELECT value FROM json_each(:attachmentIds))',
        { attachmentIds: JSON.stringify(attachmentIds) },
      );
      this.#database.run('UPDATE messages SET has_attachments = 1 WHERE id = :messageId', { messageId });
    });
  }

  findAttachment(messageId: number, attachmentId: number): AttachmentRecord | null {
    const row = this.#database.get<AttachmentRow>(
      'SELECT * FROM message_attachments WHERE id = :attachmentId AND message_id = :messageId',
      { attachmentId, messageId },
    );
    return row ? toAttachmentRecord(row) : null;
  }

  countCached(): { messages: number; bodies: number } {
    const row = this.#database.get<{ messages: number; bodies: number }>(
      'SELECT (SELECT COUNT(*) FROM messages) AS messages, (SELECT COUNT(*) FROM message_bodies) AS bodies',
    );
    return row ?? { messages: 0, bodies: 0 };
  }

  // ---------- 内部 ----------

  #buildListConditions(criteria: MessageListCriteria): string[] {
    const conditions = ['m.pending_operation_id IS NULL', SCOPE_CONDITIONS[criteria.scope]];
    if (criteria.accountId) {
      conditions.push('m.account_id = :accountId');
    }
    if (criteria.scope !== 'folder') {
      conditions.push(EXCLUDE_LABEL_DUPLICATES);
    }
    const filterCondition = FILTER_CONDITIONS[criteria.filter];
    if (filterCondition) {
      conditions.push(filterCondition);
    }
    if (!criteria.search) {
      // 服务器搜索带回的零散旧邮件不能混进连续时间线，否则会出现看似缺失的断层
      conditions.push('(f.oldest_synced_uid IS NULL OR m.uid >= f.oldest_synced_uid)');
      return conditions;
    }
    if (criteria.search.matchExpression) {
      conditions.push('m.id IN (SELECT rowid FROM message_search WHERE message_search MATCH :matchExpression)');
    }
    if (criteria.search.fromKeyword) {
      conditions.push("(m.from_name LIKE :fromPattern ESCAPE '\\' OR m.from_address LIKE :fromPattern ESCAPE '\\')");
    }
    if (criteria.search.toKeyword) {
      conditions.push("(m.to_json LIKE :toPattern ESCAPE '\\' OR m.cc_json LIKE :toPattern ESCAPE '\\')");
    }
    if (criteria.search.isRead !== null) {
      conditions.push(`m.is_read = ${toFlag(criteria.search.isRead)}`);
    }
    if (criteria.search.isStarred) {
      conditions.push('m.is_starred = 1');
    }
    if (criteria.search.hasAttachments) {
      conditions.push('m.has_attachments = 1');
    }
    return conditions;
  }

  #bindListParameters(criteria: MessageListCriteria, parameters: SqlParameters): void {
    if (criteria.scope === 'folder') {
      parameters.folderId = criteria.folderId;
    }
    if (criteria.accountId) {
      parameters.accountId = criteria.accountId;
    }
    if (criteria.search?.matchExpression) {
      parameters.matchExpression = criteria.search.matchExpression;
    }
    if (criteria.search?.fromKeyword) {
      parameters.fromPattern = toLikePattern(criteria.search.fromKeyword);
    }
    if (criteria.search?.toKeyword) {
      parameters.toPattern = toLikePattern(criteria.search.toKeyword);
    }
  }

  #insertHeader(accountId: string, folderId: number, header: MessageHeader): number | null {
    const result = this.#database.run(
      `INSERT INTO messages (
         account_id, folder_id, uid, message_id_header, references_json, thread_key, subject,
         from_name, from_address, to_json, cc_json, bcc_json, reply_to_json,
         received_at, size_bytes, is_read, is_starred, is_answered, is_forwarded, is_draft, is_unreadable,
         has_attachments, body_segments_json, body_bytes, unsubscribe_url
       ) VALUES (
         :accountId, :folderId, :uid, :messageIdHeader, :referencesJson, :threadKey, :subject,
         :fromName, :fromAddress, :toJson, :ccJson, :bccJson, :replyToJson,
         :receivedAt, :sizeBytes, :isRead, :isStarred, :isAnswered, :isForwarded, :isDraft, :isUnreadable,
         :hasAttachments, :bodySegmentsJson, :bodyBytes, :unsubscribeUrl
       ) ON CONFLICT (folder_id, uid) DO NOTHING`,
      {
        accountId,
        folderId,
        uid: header.uid,
        messageIdHeader: header.messageIdHeader,
        referencesJson: JSON.stringify(header.references),
        threadKey: this.#resolveThreadKey(accountId, header),
        subject: header.subject,
        fromName: header.from?.name ?? '',
        fromAddress: header.from?.address ?? '',
        toJson: JSON.stringify(header.to),
        ccJson: JSON.stringify(header.cc),
        bccJson: JSON.stringify(header.bcc),
        replyToJson: JSON.stringify(header.replyTo),
        receivedAt: header.receivedAt,
        sizeBytes: header.sizeBytes,
        isRead: toFlag(header.isRead),
        isStarred: toFlag(header.isStarred),
        isAnswered: toFlag(header.isAnswered),
        isForwarded: toFlag(header.isForwarded),
        isDraft: toFlag(header.isDraft),
        isUnreadable: toFlag(header.isUnreadable),
        hasAttachments: toFlag(header.attachments.some((attachment) => !attachment.isInline)),
        bodySegmentsJson: JSON.stringify(header.bodySegments),
        bodyBytes: measureBody(header.bodySegments),
        unsubscribeUrl: header.unsubscribeUrl,
      },
    );
    if (result.changes === 0) {
      return null;
    }
    const messageId = result.lastInsertRowid;
    for (const attachment of header.attachments) {
      this.#database.run(
        `INSERT INTO message_attachments (message_id, part, file_name, content_type, size_bytes, content_id, is_inline)
         VALUES (:messageId, :part, :fileName, :contentType, :sizeBytes, :contentId, :isInline)`,
        {
          messageId,
          part: attachment.part,
          fileName: attachment.fileName,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          contentId: attachment.contentId,
          isInline: toFlag(attachment.isInline),
        },
      );
    }
    this.#writeSearchIndex(messageId, header, '');
    return messageId;
  }

  /** 规范的客户端会带完整 References；只有 In-Reply-To 时借助已缓存的父邮件找到会话根 */
  #resolveThreadKey(accountId: string, header: MessageHeader): string {
    const [rootReference] = header.references;
    if (rootReference) {
      return rootReference;
    }
    if (header.inReplyTo) {
      const parent = this.#database.get<{ thread_key: string }>(
        `SELECT thread_key FROM messages
         WHERE account_id = :accountId AND message_id_header = :inReplyTo AND thread_key <> '' LIMIT 1`,
        { accountId, inReplyTo: header.inReplyTo },
      );
      return parent?.thread_key ?? header.inReplyTo;
    }
    return header.messageIdHeader;
  }

  #writeSearchIndex(
    messageId: number,
    source: Pick<MessageRecord, 'subject' | 'from' | 'to' | 'cc'>,
    bodyText: string,
  ): void {
    this.#database.run(
      `INSERT OR REPLACE INTO message_search (rowid, subject, correspondents, body)
       VALUES (:messageId, :subject, :correspondents, :body)`,
      {
        messageId,
        subject: segmentForIndex(source.subject),
        correspondents: toCorrespondents([source.from, ...source.to, ...source.cc]),
        body: segmentForIndex(bodyText.slice(0, MAX_INDEXED_BODY_LENGTH)),
      },
    );
  }
}

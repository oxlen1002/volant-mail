import type { DatabaseSync } from 'node:sqlite';
import { PRODUCT_NAME } from '@volant/shared/brand';

/**
 * 迁移按数组顺序执行，已执行的数量记录在 PRAGMA user_version。
 * 只允许在末尾追加，已发布的迁移不得修改。
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE accounts (
    id               TEXT PRIMARY KEY,
    email            TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name     TEXT NOT NULL DEFAULT '',
    provider_id      TEXT NOT NULL,
    auth_method      TEXT NOT NULL CHECK (auth_method IN ('password', 'oauth2')),
    imap_host        TEXT NOT NULL,
    imap_port        INTEGER NOT NULL,
    imap_security    TEXT NOT NULL CHECK (imap_security IN ('tls', 'starttls', 'none')),
    imap_username    TEXT NOT NULL,
    smtp_host        TEXT NOT NULL,
    smtp_port        INTEGER NOT NULL,
    smtp_security    TEXT NOT NULL CHECK (smtp_security IN ('tls', 'starttls', 'none')),
    smtp_username    TEXT NOT NULL,
    use_proxy        INTEGER NOT NULL DEFAULT 0,
    outgoing_channel TEXT NOT NULL DEFAULT 'smtp' CHECK (outgoing_channel IN ('smtp', 'graph')),
    signature_html   TEXT NOT NULL DEFAULT '',
    sort_order       INTEGER NOT NULL DEFAULT 0,
    last_synced_at   INTEGER,
    created_at       INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE account_credentials (
    account_id TEXT PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
    iv         BLOB NOT NULL,
    auth_tag   BLOB NOT NULL,
    ciphertext BLOB NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE folders (
    id                INTEGER PRIMARY KEY,
    account_id        TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    path              TEXT NOT NULL,
    name              TEXT NOT NULL,
    parent_path       TEXT NOT NULL DEFAULT '',
    delimiter         TEXT NOT NULL DEFAULT '/',
    role              TEXT,
    is_selectable     INTEGER NOT NULL DEFAULT 1,
    uid_validity      TEXT,
    uid_next          INTEGER,
    highest_modseq    TEXT,
    oldest_synced_uid INTEGER,
    has_older         INTEGER NOT NULL DEFAULT 1,
    total_count       INTEGER NOT NULL DEFAULT 0,
    unread_count      INTEGER NOT NULL DEFAULT 0,
    last_synced_at    INTEGER,
    UNIQUE (account_id, path)
  ) STRICT;
  CREATE INDEX folders_by_role ON folders (role, account_id);

  -- AUTOINCREMENT 保证编号永不复用：附件地址以编号为键并允许浏览器长期缓存
  CREATE TABLE messages (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id           TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    folder_id            INTEGER NOT NULL REFERENCES folders (id) ON DELETE CASCADE,
    uid                  INTEGER NOT NULL,
    message_id_header    TEXT NOT NULL DEFAULT '',
    references_json      TEXT NOT NULL DEFAULT '[]',
    thread_key           TEXT NOT NULL DEFAULT '',
    subject              TEXT NOT NULL DEFAULT '',
    from_name            TEXT NOT NULL DEFAULT '',
    from_address         TEXT NOT NULL DEFAULT '',
    to_json              TEXT NOT NULL DEFAULT '[]',
    cc_json              TEXT NOT NULL DEFAULT '[]',
    bcc_json             TEXT NOT NULL DEFAULT '[]',
    reply_to_json        TEXT NOT NULL DEFAULT '[]',
    snippet              TEXT,
    received_at          INTEGER NOT NULL,
    size_bytes           INTEGER NOT NULL DEFAULT 0,
    is_read              INTEGER NOT NULL DEFAULT 0,
    is_starred           INTEGER NOT NULL DEFAULT 0,
    is_answered          INTEGER NOT NULL DEFAULT 0,
    is_forwarded         INTEGER NOT NULL DEFAULT 0,
    is_draft             INTEGER NOT NULL DEFAULT 0,
    is_unreadable        INTEGER NOT NULL DEFAULT 0,
    has_attachments      INTEGER NOT NULL DEFAULT 0,
    body_segments_json   TEXT NOT NULL DEFAULT '[]',
    body_bytes           INTEGER NOT NULL DEFAULT 0,
    unsubscribe_url      TEXT,
    pending_operation_id INTEGER,
    UNIQUE (folder_id, uid)
  ) STRICT;
  CREATE INDEX messages_by_folder_time ON messages (folder_id, received_at DESC, id DESC) WHERE pending_operation_id IS NULL;
  CREATE INDEX messages_by_time ON messages (received_at DESC, id DESC) WHERE pending_operation_id IS NULL;
  CREATE INDEX messages_unread ON messages (received_at DESC, id DESC) WHERE is_read = 0 AND pending_operation_id IS NULL;
  CREATE INDEX messages_starred ON messages (received_at DESC, id DESC) WHERE is_starred = 1 AND pending_operation_id IS NULL;
  CREATE INDEX messages_by_thread ON messages (thread_key) WHERE thread_key <> '';
  CREATE INDEX messages_by_message_id ON messages (account_id, message_id_header);
  CREATE INDEX messages_by_operation ON messages (pending_operation_id) WHERE pending_operation_id IS NOT NULL;

  CREATE TABLE message_bodies (
    message_id INTEGER PRIMARY KEY REFERENCES messages (id) ON DELETE CASCADE,
    html       TEXT,
    text       TEXT,
    fetched_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE message_attachments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id   INTEGER NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    part         TEXT NOT NULL,
    file_name    TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes   INTEGER NOT NULL,
    content_id   TEXT,
    is_inline    INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX message_attachments_by_message ON message_attachments (message_id);

  -- 只存倒排索引不存原文；中文在写入前按字切分，见 utils/search-text.ts
  CREATE VIRTUAL TABLE message_search USING fts5 (
    subject, correspondents, body,
    content = '', contentless_delete = 1,
    tokenize = "unicode61 remove_diacritics 2"
  );
  CREATE TRIGGER messages_after_delete AFTER DELETE ON messages BEGIN
    DELETE FROM message_search WHERE rowid = old.id;
  END;

  CREATE TABLE operations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id      TEXT NOT NULL,
    account_id    TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    payload_json  TEXT NOT NULL,
    execute_at    INTEGER NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    last_error    TEXT
  ) STRICT;
  CREATE INDEX operations_by_account ON operations (account_id, id);
  CREATE INDEX operations_by_batch ON operations (batch_id);

  CREATE TABLE drafts (
    id                TEXT PRIMARY KEY,
    account_id        TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    mode              TEXT NOT NULL,
    source_message_id INTEGER REFERENCES messages (id) ON DELETE SET NULL,
    to_json           TEXT NOT NULL DEFAULT '[]',
    cc_json           TEXT NOT NULL DEFAULT '[]',
    bcc_json          TEXT NOT NULL DEFAULT '[]',
    subject           TEXT NOT NULL DEFAULT '',
    body_html         TEXT NOT NULL DEFAULT '',
    in_reply_to       TEXT NOT NULL DEFAULT '',
    references_json   TEXT NOT NULL DEFAULT '[]',
    status            TEXT NOT NULL DEFAULT 'editing' CHECK (status IN ('editing', 'queued', 'sending', 'failed')),
    send_at           INTEGER,
    failure_json      TEXT,
    updated_at        INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE draft_attachments (
    id           TEXT PRIMARY KEY,
    draft_id     TEXT NOT NULL REFERENCES drafts (id) ON DELETE CASCADE,
    file_name    TEXT NOT NULL,
    content_type TEXT NOT NULL,
    size_bytes   INTEGER NOT NULL,
    is_inline    INTEGER NOT NULL DEFAULT 0,
    content_id   TEXT NOT NULL,
    storage_path TEXT NOT NULL
  ) STRICT;
  CREATE INDEX draft_attachments_by_draft ON draft_attachments (draft_id);

  CREATE TABLE contacts (
    address           TEXT PRIMARY KEY COLLATE NOCASE,
    name              TEXT NOT NULL DEFAULT '',
    sent_count        INTEGER NOT NULL DEFAULT 0,
    received_count    INTEGER NOT NULL DEFAULT 0,
    last_contacted_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE trusted_senders (
    address    TEXT PRIMARY KEY COLLATE NOCASE,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE preferences (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE ai_connections (
    service_id TEXT PRIMARY KEY,
    base_url   TEXT NOT NULL,
    model      TEXT NOT NULL,
    use_proxy  INTEGER NOT NULL DEFAULT 0,
    is_active  INTEGER NOT NULL DEFAULT 0,
    -- 本机模型不需要密钥，此时三列都为空
    iv         BLOB,
    auth_tag   BLOB,
    ciphertext BLOB,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE UNIQUE INDEX ai_connections_active ON ai_connections (is_active) WHERE is_active = 1;

  -- 以内容的摘要为主键：同一往来里的任何一封都能命中同一份总结，来了新邮件则自动失效
  CREATE TABLE message_summaries (
    source_hash   TEXT PRIMARY KEY,
    message_id    INTEGER NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    content       TEXT NOT NULL,
    message_count INTEGER NOT NULL,
    is_truncated  INTEGER NOT NULL DEFAULT 0,
    service_name  TEXT NOT NULL,
    model         TEXT NOT NULL,
    created_at    INTEGER NOT NULL
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX message_summaries_by_message ON message_summaries (message_id);

  -- 译文按段保存，中途停止后再次翻译只需补上剩余的段落
  CREATE TABLE message_translations (
    message_id  INTEGER NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    language    TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    text        TEXT NOT NULL,
    PRIMARY KEY (message_id, language, source_hash)
  ) STRICT, WITHOUT ROWID;

  -- 改名之前保存的草稿里，签名与引用使用旧的类名
  UPDATE drafts
  SET body_html = REPLACE(REPLACE(body_html, 'chisu-signature', 'volant-signature'), 'chisu-quote', 'volant-quote')
  WHERE body_html LIKE '%chisu-%';
  `,
  `
  -- 增加通过 Gmail 接口发信。SQLite 不能修改已有列的约束，因此另建一列、搬过数据再换名
  ALTER TABLE accounts ADD COLUMN next_outgoing_channel TEXT NOT NULL DEFAULT 'smtp'
    CHECK (next_outgoing_channel IN ('smtp', 'graph', 'gmail-api'));
  UPDATE accounts SET next_outgoing_channel = outgoing_channel;
  ALTER TABLE accounts DROP COLUMN outgoing_channel;
  ALTER TABLE accounts RENAME COLUMN next_outgoing_channel TO outgoing_channel;
  `,
];

/** targetVersion 只在测试里指定，用来还原旧版本创建的数据库 */
export function applyMigrations(connection: DatabaseSync, targetVersion = MIGRATIONS.length): void {
  const row = connection.prepare('PRAGMA user_version').get() as { user_version: number };
  if (row.user_version > MIGRATIONS.length) {
    throw new Error(`数据库由更新版本的 ${PRODUCT_NAME} 创建，请升级程序后再打开`);
  }
  for (let version = row.user_version; version < targetVersion; version += 1) {
    connection.exec('BEGIN IMMEDIATE');
    try {
      connection.exec(MIGRATIONS[version] ?? '');
      connection.exec(`PRAGMA user_version = ${version + 1}`);
      connection.exec('COMMIT');
    } catch (error) {
      connection.exec('ROLLBACK');
      throw error;
    }
  }
}

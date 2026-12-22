import { randomUUID } from 'node:crypto';
import { AccountRepository } from '../../src/database/repositories/account-repository.ts';
import { FolderRepository } from '../../src/database/repositories/folder-repository.ts';
import type { Database } from '../../src/database/database.ts';
import type { AccountRecord } from '../../src/models/account-record.ts';
import type { FolderDescriptor, FolderRecord } from '../../src/models/folder-record.ts';
import type { MessageHeader } from '../../src/models/message-record.ts';

const EMPTY_SECRET = { iv: new Uint8Array(12), authTag: new Uint8Array(16), ciphertext: new Uint8Array(1) };

export function buildAccount(overrides: Partial<AccountRecord> = {}): AccountRecord {
  return {
    id: randomUUID(),
    email: `${randomUUID().slice(0, 8)}@example.com`,
    displayName: '林舟',
    providerId: 'custom',
    authMethod: 'password',
    imap: { host: '127.0.0.1', port: 143, security: 'none' },
    imapUsername: 'user',
    smtp: { host: '127.0.0.1', port: 25, security: 'none' },
    smtpUsername: 'user',
    useProxy: false,
    outgoingChannel: 'smtp',
    signatureHtml: '',
    sortOrder: 0,
    lastSyncedAt: null,
    createdAt: Date.now(),
    ...overrides,
  };
}

export function insertAccount(database: Database, overrides: Partial<AccountRecord> = {}): AccountRecord {
  const account = buildAccount(overrides);
  new AccountRepository(database).insert(account, EMPTY_SECRET);
  return account;
}

export function buildFolder(path: string, role: FolderDescriptor['role']): FolderDescriptor {
  return { path, name: path, parentPath: '', delimiter: '/', role, isSelectable: true };
}

export function insertFolders(
  database: Database,
  accountId: string,
  descriptors: FolderDescriptor[],
): Map<string, FolderRecord> {
  const repository = new FolderRepository(database);
  repository.replaceTree(accountId, descriptors);
  return new Map(repository.listByAccount(accountId).map((folder) => [folder.path, folder]));
}

export function buildHeader(uid: number, overrides: Partial<MessageHeader> = {}): MessageHeader {
  return {
    uid,
    messageIdHeader: `<message-${uid}@example.com>`,
    inReplyTo: '',
    references: [],
    subject: `主题 ${uid}`,
    from: { name: '周牧', address: 'zhou@example.com' },
    to: [{ name: '林舟', address: 'lin@example.com' }],
    cc: [],
    bcc: [],
    replyTo: [],
    receivedAt: 1_700_000_000_000 + uid * 1000,
    sizeBytes: 1024,
    isRead: false,
    isStarred: false,
    isAnswered: false,
    isForwarded: false,
    isDraft: false,
    bodySegments: [],
    attachments: [],
    unsubscribeUrl: null,
    isUnreadable: false,
    ...overrides,
  };
}

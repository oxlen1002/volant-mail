import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { DEFAULT_PREFERENCES } from '@volant/shared/contracts';
import { Database } from '../../src/database/database.ts';
import { ContactRepository } from '../../src/database/repositories/contact-repository.ts';
import { DraftRepository } from '../../src/database/repositories/draft-repository.ts';
import { FolderRepository } from '../../src/database/repositories/folder-repository.ts';
import { OperationRepository } from '../../src/database/repositories/operation-repository.ts';
import { PreferenceRepository } from '../../src/database/repositories/preference-repository.ts';
import { CredentialVault, MASTER_KEY_LENGTH } from '../../src/security/credential-vault.ts';
import { buildFolder, insertAccount, insertFolders } from '../support/record-factory.ts';

describe('辅助仓储', () => {
  let database: Database;

  beforeEach(() => {
    database = new Database(':memory:');
  });

  it('联系人建议优先返回写过信的人，自动通知排最后', () => {
    const contacts = new ContactRepository(database);
    contacts.record([{ name: '自动通知', address: 'noreply@corp.cn' }], 'received', 300);
    contacts.record([{ name: '周牧', address: 'zhou@corp.cn' }], 'received', 200);
    contacts.record([{ name: '陈砚秋', address: 'chen@corp.cn' }], 'sent', 100);
    assert.deepEqual(
      contacts.suggest('corp', 10).map((contact) => contact.name),
      ['陈砚秋', '周牧', '自动通知'],
    );
    assert.deepEqual(contacts.suggest('%', 10), []);
  });

  it('同一地址大小写不同视为同一联系人，并采用较新的称呼', () => {
    const contacts = new ContactRepository(database);
    contacts.record([{ name: '小周', address: 'Zhou@corp.cn' }], 'received', 100);
    contacts.record([{ name: '周牧', address: 'zhou@corp.cn' }], 'received', 200);
    contacts.record([{ name: '', address: 'zhou@corp.cn' }], 'received', 300);
    const suggestions = contacts.suggest('zhou', 10);
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0]?.name, '周牧');
  });

  it('偏好设置忽略已失效的历史取值', () => {
    const preferences = new PreferenceRepository(database);
    preferences.save({ theme: 'dark', readerFontSize: 18 });
    database.run("INSERT INTO preferences (key, value_json) VALUES ('density', '\"huge\"'), ('removedOption', '1')");
    assert.deepEqual(preferences.load(), { ...DEFAULT_PREFERENCES, theme: 'dark', readerFontSize: 18 });
  });

  it('文件夹列表以服务器为准，更新时保留同步进度', () => {
    const account = insertAccount(database);
    const folders = insertFolders(database, account.id, [buildFolder('INBOX', 'inbox'), buildFolder('旧项目', null)]);
    const inbox = folders.get('INBOX');
    assert.ok(inbox);
    const repository = new FolderRepository(database);
    repository.saveSyncState(inbox.id, {
      uidValidity: '1',
      uidNext: 10,
      highestModseq: null,
      oldestSyncedUid: 1,
      hasOlder: false,
      totalCount: 9,
      unreadCount: 2,
    });
    repository.replaceTree(account.id, [buildFolder('INBOX', 'inbox'), buildFolder('新项目', null)]);
    assert.deepEqual(repository.listByAccount(account.id).map((folder) => folder.path), ['INBOX', '新项目']);
    assert.equal(repository.findById(inbox.id)?.uidNext, 10);
    repository.adjustCounts(inbox.id, { total: -20, unread: -20 });
    assert.equal(repository.findById(inbox.id)?.unreadCount, 0);
  });

  it('操作队列严格按提交顺序取出，退出时提前结束撤销期', () => {
    const account = insertAccount(database);
    const operations = new OperationRepository(database);
    const insertDelete = (batchId: string, executeAt: number): number =>
      operations.insert({ batchId, accountId: account.id, payload: { kind: 'delete', folderId: 1, uidValidity: '1', uids: [1] }, executeAt });
    const firstId = insertDelete('first', 5_000);
    insertDelete('second', 1_000);
    assert.equal(operations.findFirst(account.id)?.batchId, 'first');
    operations.recordRejection(firstId, '服务器拒绝');
    assert.equal(operations.findFirst(account.id)?.attemptCount, 1);
    operations.expireUndoWindow(900);
    assert.equal(operations.findFirst(account.id)?.executeAt, 900);
    assert.deepEqual(operations.listAccountIds(), [account.id]);
    operations.delete(firstId);
    assert.equal(operations.findFirst(account.id)?.batchId, 'second');
  });

  it('草稿保存、附件与账户删除级联', () => {
    const account = insertAccount(database);
    const drafts = new DraftRepository(database);
    drafts.save({
      id: 'draft-1',
      accountId: account.id,
      mode: 'new',
      sourceMessageId: null,
      to: [{ name: '周牧', address: 'zhou@corp.cn' }],
      cc: [],
      bcc: [],
      subject: '初稿',
      bodyHtml: '<p>你好</p>',
      inReplyTo: '',
      references: [],
      status: 'editing',
      sendAt: null,
      failure: null,
      updatedAt: 1,
    });
    const saved = drafts.findById('draft-1');
    assert.ok(saved);
    drafts.save({ ...saved, subject: '定稿', status: 'queued', sendAt: 99 });
    assert.equal(drafts.findById('draft-1')?.subject, '定稿');
    assert.equal(drafts.listByStatus('queued').length, 1);
    database.run('DELETE FROM accounts WHERE id = :id', { id: account.id });
    assert.equal(drafts.findById('draft-1'), null);
  });

  it('凭据密文不能被挪到其他账户使用', () => {
    const vault = new CredentialVault(Buffer.alloc(MASTER_KEY_LENGTH, 7));
    const sealed = vault.seal('account-one', { kind: 'password', password: 'sandbox-secret' });
    assert.ok(!Buffer.from(sealed.ciphertext).toString('utf8').includes('sandbox-secret'));
    assert.deepEqual(vault.open('account-one', sealed), { kind: 'password', password: 'sandbox-secret' });
    assert.equal(vault.open('account-two', sealed), null);
  });
});

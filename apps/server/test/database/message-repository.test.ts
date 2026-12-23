import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { Database } from '../../src/database/database.ts';
import { FolderRepository } from '../../src/database/repositories/folder-repository.ts';
import {
  type MessageListCriteria,
  MessageRepository,
} from '../../src/database/repositories/message-repository.ts';
import type { AccountRecord } from '../../src/models/account-record.ts';
import type { FolderRecord } from '../../src/models/folder-record.ts';
import { parseSearchQuery } from '../../src/utils/search-text.ts';
import { buildFolder, buildHeader, insertAccount, insertFolders } from '../support/record-factory.ts';

const listCriteria = (overrides: Partial<MessageListCriteria>): MessageListCriteria => ({
  scope: 'inbox',
  folderId: null,
  accountId: null,
  filter: 'all',
  search: null,
  cursor: null,
  limit: 50,
  ...overrides,
});

describe('MessageRepository', () => {
  let database: Database;
  let messages: MessageRepository;
  let account: AccountRecord;
  let folders: Map<string, FolderRecord>;

  const folderId = (path: string): number => {
    const folder = folders.get(path);
    assert.ok(folder, `缺少文件夹 ${path}`);
    return folder.id;
  };

  const search = (query: string, overrides: Partial<MessageListCriteria> = {}): number[] =>
    messages
      .listPage(listCriteria({ scope: 'all-mail', search: parseSearchQuery(query), ...overrides }))
      .map((message) => message.uid);

  beforeEach(() => {
    database = new Database(':memory:');
    messages = new MessageRepository(database);
    account = insertAccount(database);
    folders = insertFolders(database, account.id, [
      buildFolder('INBOX', 'inbox'),
      buildFolder('Sent', 'sent'),
      buildFolder('Trash', 'trash'),
      buildFolder('All Mail', 'all'),
      buildFolder('项目', null),
    ]);
  });

  it('重复写入同一 UID 不会产生重复邮件', () => {
    assert.equal(messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(1), buildHeader(2)]).length, 2);
    assert.equal(messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(2), buildHeader(3)]).length, 1);
    assert.equal(messages.listPage(listCriteria({})).length, 3);
  });

  it('按文件夹找出最新一封的 UID，没有邮件时为空', () => {
    assert.equal(messages.findHighestUid(folderId('INBOX')), null);
    messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(7), buildHeader(3)]);
    messages.insertHeaders(account.id, folderId('Sent'), [buildHeader(40)]);
    assert.equal(messages.findHighestUid(folderId('INBOX')), 7);
  });

  it('游标分页在时间相同时也不会重复或遗漏', () => {
    const headers = Array.from({ length: 25 }, (_, index) => buildHeader(index + 1, { receivedAt: 1_700_000_000_000 }));
    messages.insertHeaders(account.id, folderId('INBOX'), headers);
    const collectedUids: number[] = [];
    let cursor: MessageListCriteria['cursor'] = null;
    for (;;) {
      const page = messages.listPage(listCriteria({ cursor, limit: 10 }));
      collectedUids.push(...page.map((message) => message.uid));
      const lastMessage = page.at(-1);
      if (page.length < 10 || !lastMessage) break;
      cursor = { receivedAt: lastMessage.receivedAt, id: lastMessage.id };
    }
    assert.equal(collectedUids.length, 25);
    assert.equal(new Set(collectedUids).size, 25);
  });

  it('两个字的中文词可以命中正文、主题与发件人', () => {
    const [firstId] = messages.insertHeaders(account.id, folderId('INBOX'), [
      buildHeader(1, { subject: '季度复盘会议纪要' }),
      buildHeader(2, { subject: 'Weekly report', from: { name: '陈砚秋', address: 'chen@studio.cn' } }),
    ]);
    assert.ok(firstId);
    const message = messages.findById(firstId);
    assert.ok(message);
    messages.saveBody(message, { html: null, text: '附上预算表格' }, '附上预算表格');

    assert.deepEqual(search('复盘'), [1]);
    assert.deepEqual(search('预算'), [1]);
    assert.deepEqual(search('砚秋'), [2]);
    assert.deepEqual(search('week'), [2]);
    assert.deepEqual(search('盘复'), []);
    assert.deepEqual(search('主题:复盘'), [1]);
    assert.deepEqual(search('from:studio.cn'), [2]);
  });

  it('搜索词中的通配符与引号被当作普通字符', () => {
    messages.insertHeaders(account.id, folderId('INBOX'), [
      buildHeader(1, { from: { name: '100%_折扣', address: 'sale@shop.cn' } }),
      buildHeader(2),
    ]);
    assert.deepEqual(search('from:100%_'), [1]);
    assert.deepEqual(search('from:%'), [1]);
    assert.doesNotThrow(() => search('"未闭合 AND ( OR *'));
    assert.doesNotThrow(() => search("' OR 1=1 --"));
  });

  it('聚合视图排除已删除邮件，并对 Gmail 所有邮件去重', () => {
    const shared = { messageIdHeader: '<shared@example.com>', isStarred: true };
    messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(1, shared)]);
    messages.insertHeaders(account.id, folderId('All Mail'), [
      buildHeader(11, shared),
      buildHeader(12, { messageIdHeader: '<archived@example.com>', isStarred: true }),
    ]);
    messages.insertHeaders(account.id, folderId('Trash'), [buildHeader(21, { isStarred: true })]);

    assert.deepEqual(messages.listPage(listCriteria({ scope: 'starred' })).map((message) => message.uid), [12, 1]);
    assert.deepEqual(messages.listPage(listCriteria({ scope: 'archive' })).map((message) => message.uid), [12]);
    assert.deepEqual(messages.listPage(listCriteria({ scope: 'trash' })).map((message) => message.uid), [21]);
  });

  it('同步窗口之外的旧邮件只在搜索时出现', () => {
    messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(5, { subject: '旧合同' }), buildHeader(100)]);
    new FolderRepository(database).extendWindow(folderId('INBOX'), { oldestSyncedUid: 100, hasOlder: true });
    assert.deepEqual(messages.listPage(listCriteria({})).map((message) => message.uid), [100]);
    assert.deepEqual(search('旧合同', { scope: 'inbox' }), [5]);
  });

  it('移动中的邮件立即隐藏，撤销后恢复，完成后迁移到目标文件夹', () => {
    const insertedIds = messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(1), buildHeader(2)]);
    messages.assignPendingOperation(insertedIds, 7);
    assert.equal(messages.listPage(listCriteria({})).length, 0);

    messages.releasePendingOperation(7);
    assert.equal(messages.listPage(listCriteria({})).length, 2);

    messages.assignPendingOperation(insertedIds, 8);
    messages.completeMove(8, folderId('Trash'), new Map([[1, 900]]));
    const trashed = messages.listPage(listCriteria({ scope: 'trash' }));
    assert.deepEqual(trashed.map((message) => message.uid), [900]);
    assert.equal(messages.listPage(listCriteria({})).length, 0);
  });

  it('只有 In-Reply-To 的回复也能归入原会话', () => {
    messages.insertHeaders(account.id, folderId('INBOX'), [
      buildHeader(1, { messageIdHeader: '<root@x>' }),
      buildHeader(2, { messageIdHeader: '<reply-1@x>', references: ['<root@x>'], inReplyTo: '<root@x>' }),
    ]);
    messages.insertHeaders(account.id, folderId('Sent'), [
      buildHeader(3, { messageIdHeader: '<reply-2@x>', inReplyTo: '<reply-1@x>' }),
    ]);
    const [root] = messages.listPage(listCriteria({ cursor: null })).slice(-1);
    assert.ok(root);
    assert.deepEqual(messages.listThread(root).map((message) => message.messageIdHeader), ['<root@x>', '<reply-1@x>', '<reply-2@x>']);
  });

  it('往来邮件总是包含正在看的这一封，其他文件夹里的副本不重复列出', () => {
    const thread = { messageIdHeader: '<root@x>' };
    messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(1, thread)]);
    const [trashedId = 0] = messages.insertHeaders(account.id, folderId('Trash'), [buildHeader(2, thread)]);
    const trashedCopy = messages.findById(trashedId);
    assert.ok(trashedCopy);
    assert.deepEqual(messages.listThread(trashedCopy).map((message) => message.id), [trashedId]);

    const [singleId = 0] = messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(3, { messageIdHeader: '' })]);
    const single = messages.findById(singleId);
    assert.ok(single);
    assert.deepEqual(messages.listThread(single).map((message) => message.id), [singleId]);
  });

  it('正文缓存超限时只清理最久未读的，搜索索引保留', () => {
    const insertedIds = messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(1), buildHeader(2), buildHeader(3)]);
    for (const message of messages.findByIds(insertedIds)) {
      messages.saveBody(message, { html: null, text: '山川' }, '山川');
    }
    assert.equal(messages.pruneBodies(1), 2);
    assert.equal(messages.countCached().bodies, 1);
    assert.equal(search('山川').length, 3);
  });

  it('删除账户会级联清理邮件与索引', () => {
    messages.insertHeaders(account.id, folderId('INBOX'), [buildHeader(1, { subject: '机密' })]);
    database.run('DELETE FROM accounts WHERE id = :accountId', { accountId: account.id });
    assert.equal(messages.countCached().messages, 0);
    const indexed = database.get<{ total: number }>(
      "SELECT COUNT(*) AS total FROM message_search WHERE message_search MATCH '\"机 密\"'",
    );
    assert.equal(indexed?.total, 0);
  });
});

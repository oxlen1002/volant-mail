import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { encodeMailboxName, type MailSandbox, type MailSandboxOptions, startMailSandbox } from '@volant/mail-sandbox';
import { getProvider } from '@volant/shared/providers';
import type { ImapFlow } from 'imapflow';
import { Database } from '../../src/database/database.ts';
import { FolderRepository } from '../../src/database/repositories/folder-repository.ts';
import { MessageRepository } from '../../src/database/repositories/message-repository.ts';
import { OperationRepository } from '../../src/database/repositories/operation-repository.ts';
import { toFolderDescriptors } from '../../src/mail/imap/folder-role-resolver.ts';
import { FolderSynchronizer, type FolderSyncOutcome } from '../../src/mail/imap/folder-synchronizer.ts';
import { closeImapClient, openImapClient } from '../../src/mail/imap/imap-client-factory.ts';
import { loadBody, loadSnippets } from '../../src/mail/imap/message-content-loader.ts';
import type { FolderRecord } from '../../src/models/folder-record.ts';
import { createSilentLogger } from '../../src/utils/logger.ts';
import { composeRawMail } from '../support/mail-fixture.ts';
import { insertAccount } from '../support/record-factory.ts';

const USER = { email: 'lin@sandbox.test', password: 'sandbox-code', displayName: '林舟' };

/** 各家服务器支持的扩展、报告的信息多少不一，同一组行为在它们上面都必须成立 */
const SERVER_VARIANTS: ReadonlyArray<{ label: string; traits: Pick<MailSandboxOptions, 'plugins' | 'omitsUidNext'> }> = [
  { label: '标准服务器', traits: { plugins: ['ID', 'IDLE', 'MOVE', 'UIDPLUS', 'SPECIAL-USE'] } },
  { label: '支持 CONDSTORE 的服务器', traits: { plugins: ['ID', 'IDLE', 'MOVE', 'UIDPLUS', 'SPECIAL-USE', 'ENABLE', 'CONDSTORE'] } },
  { label: '不报告 UIDNEXT 的服务器', traits: { plugins: ['ID', 'UIDPLUS', 'SPECIAL-USE'], omitsUidNext: true } },
];

for (const { label, traits } of SERVER_VARIANTS) {
  describe(`FolderSynchronizer · ${label}`, () => {
    let sandbox: MailSandbox;
    let client: ImapFlow;
    let database: Database;
    let folders: FolderRepository;
    let messages: MessageRepository;
    let synchronizer: FolderSynchronizer;
    let accountId: string;

    const getInbox = (): FolderRecord => {
      const inbox = folders.findByRole(accountId, 'inbox');
      assert.ok(inbox);
      return inbox;
    };
    const connect = (): Promise<ImapFlow> =>
      openImapClient(
        {
          endpoint: { host: '127.0.0.1', port: sandbox.imapPort, security: 'none' },
          username: USER.email,
          authentication: { kind: 'password', password: USER.password },
          proxyUrl: null,
          traits: getProvider('custom').traits,
        },
        'interactive',
        createSilentLogger(),
      );
    const synchronizeInbox = (): Promise<FolderSyncOutcome> =>
      synchronizer.synchronize(client, getInbox(), () => undefined);
    const listInboxUids = (): number[] =>
      messages
        .listPage({ scope: 'inbox', folderId: null, accountId, filter: 'all', search: null, cursor: null, limit: 1000 })
        .map((message) => message.uid);

    before(async () => {
      sandbox = await startMailSandbox({ users: [USER], ...traits });
    });

    after(async () => {
      await sandbox.stop();
    });

    beforeEach(async () => {
      sandbox.imapServer.control.reset();
      sandbox.imapServer.script.clear();
      database = new Database(':memory:');
      folders = new FolderRepository(database);
      messages = new MessageRepository(database);
      synchronizer = new FolderSynchronizer({ folders, messages, operations: new OperationRepository(database) });
      accountId = insertAccount(database).id;
      client = await connect();
      folders.replaceTree(accountId, toFolderDescriptors(await client.list()));
    });

    afterEach(async () => {
      await closeImapClient(client);
    });

    it('首次同步只取最近窗口，并能继续加载更早的邮件', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      for (let index = 1; index <= 320; index += 1) {
        mailbox.addMessage('INBOX', { raw: `Subject: mail ${index}\r\n\r\nbody`, internaldate: new Date(1_700_000_000_000 + index * 60_000) });
      }
      const outcome = await synchronizeInbox();
      assert.equal(outcome.isInitialSync, true);
      assert.equal(outcome.insertedIds.length, 200);
      assert.equal(getInbox().hasOlder, true);
      assert.equal(getInbox().totalCount, 320);
      assert.equal(listInboxUids()[0], 320);

      assert.equal(await synchronizer.loadOlder(client, getInbox()), 100);
      assert.equal(await synchronizer.loadOlder(client, getInbox()), 20);
      assert.equal(getInbox().hasOlder, false);
      assert.deepEqual(listInboxUids(), Array.from({ length: 320 }, (_, index) => 320 - index));
    });

    it('首次同步中途断线，重连后从头再来，半途留下的邮件也会与服务器对齐', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      for (let index = 1; index <= 80; index += 1) {
        mailbox.addMessage('INBOX', { raw: `Subject: mail ${index}\r\n\r\nbody` });
      }
      const interruption = sandbox.imapServer.script.add({ on: 'command', command: 'FETCH', nth: 2, send: '* BYE\r\n', close: true });
      await assert.rejects(synchronizeInbox());
      assert.equal(interruption.hits, 1);
      assert.equal(getInbox().lastSyncedAt, null);
      assert.equal(listInboxUids().length, 50, '断线前收到的第一批已经可以阅读');
      interruption.remove();

      // 重连之前，已经收到的邮件在别处被删除、标为已读
      mailbox.expungeMessages('INBOX', [79]);
      mailbox.setFlags('INBOX', [80], ['\\Seen']);
      client = await connect();
      assert.equal((await synchronizeInbox()).isInitialSync, true);
      assert.deepEqual(listInboxUids().sort((left, right) => left - right), mailbox.listMessages('INBOX').map(({ uid }) => uid));
      assert.equal(messages.listCachedStates(getInbox().id, 80)[0]?.isRead, true);
      assert.equal(getInbox().unreadCount, 78);
      const repeated = await synchronizeInbox();
      assert.deepEqual([repeated.isInitialSync, repeated.hasChanges], [false, false]);
    });

    it('同步期间别处改了标记：服务器插进来的通知不会被当成邮件', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      for (let index = 1; index <= 60; index += 1) {
        mailbox.addMessage('INBOX', { raw: `Subject: mail ${index}\r\n\r\nbody` });
      }
      // 首批抓取最近 50 封。通知可能不带 UID，可能属于还没轮到的邮件，也可能先于或晚于邮件本身
      sandbox.imapServer.script.add({
        on: 'response',
        command: 'FETCH',
        untagged: true,
        times: 1,
        before: '* 60 FETCH (FLAGS (\\Seen))\r\n* 5 FETCH (UID 5 FLAGS (\\Seen))\r\n* 58 FETCH (UID 58 FLAGS ())\r\n',
      });
      sandbox.imapServer.script.add({ on: 'response', command: 'FETCH', untagged: false, times: 1, before: '* 59 FETCH (FLAGS (\\Seen))\r\n' });

      const outcome = await synchronizeInbox();
      assert.equal(outcome.insertedIds.length, 60);
      const cachedStates = messages.listCachedStates(getInbox().id, 1);
      assert.deepEqual(cachedStates.filter(({ isUnreadable }) => isUnreadable), []);
      assert.deepEqual(cachedStates.filter(({ isRead }) => isRead).map(({ uid }) => uid), [59], '标记以后到的为准');
    });

    it('增量同步能发现新邮件、标记变化与删除', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      for (let index = 1; index <= 5; index += 1) {
        mailbox.addMessage('INBOX', { raw: `Subject: mail ${index}\r\n\r\nbody` });
      }
      await synchronizeInbox();
      assert.equal(getInbox().unreadCount, 5);

      mailbox.addMessage('INBOX', { raw: 'Subject: fresh\r\n\r\nbody' });
      mailbox.setFlags('INBOX', [2], ['\\Seen', '\\Flagged']);
      mailbox.expungeMessages('INBOX', [3]);
      const outcome = await synchronizeInbox();

      assert.equal(outcome.isInitialSync, false);
      assert.equal(outcome.insertedIds.length, 1);
      assert.deepEqual(listInboxUids().sort(), [1, 2, 4, 5, 6]);
      const flagged = messages.listCachedStates(getInbox().id, 1).find((state) => state.uid === 2);
      assert.equal(flagged?.isRead, true);
      assert.equal(flagged?.isStarred, true);
      assert.equal(getInbox().unreadCount, 4);
      assert.equal((await synchronizeInbox()).hasChanges, false);
    });

    it('收件箱被清空后本地同步清空，再来新信仍能收到', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      mailbox.addMessage('INBOX', { raw: 'Subject: only\r\n\r\nbody' });
      await synchronizeInbox();
      mailbox.expungeMessages('INBOX', [1]);
      await synchronizeInbox();
      assert.deepEqual(listInboxUids(), []);
      mailbox.addMessage('INBOX', { raw: 'Subject: next\r\n\r\nbody' });
      await synchronizeInbox();
      assert.deepEqual(listInboxUids(), [2]);
    });

    it('服务器一时读不出的邮件先占位，恢复后换成真实内容并算作新邮件', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      mailbox.addMessage('INBOX', { raw: 'Subject: first\r\n\r\nbody' });
      await synchronizeInbox();
      sandbox.imapServer.script.add({
        on: 'command',
        command: 'UID FETCH',
        match: /ENVELOPE/,
        send: '$TAG NO [UNAVAILABLE] Temporary storage failure\r\n',
      });
      mailbox.addMessage('INBOX', { raw: 'Subject: second\r\n\r\nbody' });
      await synchronizeInbox();
      const readStates = (): Array<[number, boolean]> =>
        messages.listCachedStates(getInbox().id, 1).map((state) => [state.uid, state.isUnreadable]);
      assert.deepEqual(readStates(), [[1, false], [2, true]]);

      sandbox.imapServer.script.clear();
      const outcome = await synchronizeInbox();
      assert.deepEqual(messages.findByIds(outcome.insertedIds).map((message) => message.subject), ['second']);
      assert.deepEqual(readStates(), [[1, false], [2, false]]);
      assert.equal(getInbox().unreadCount, 2);
    });

    it('UIDVALIDITY 变化时作废本地缓存并重新同步', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      mailbox.addMessage('INBOX', { raw: 'Subject: first\r\n\r\nbody' });
      await synchronizeInbox();
      const previousUidValidity = getInbox().uidValidity;
      // 服务器会同时断开选中该文件夹的会话，重连后才能看到新的标识
      mailbox.resetUidValidity('INBOX');
      client = await connect();
      const outcome = await synchronizeInbox();
      assert.equal(outcome.isInitialSync, true);
      assert.notEqual(getInbox().uidValidity, previousUidValidity);
      assert.equal(listInboxUids().length, 1);
    });

    it('尚未同步到服务器的本地已读状态不会被覆盖', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      mailbox.addMessage('INBOX', { raw: 'Subject: first\r\n\r\nbody' });
      mailbox.addMessage('INBOX', { raw: 'Subject: second\r\n\r\nbody' });
      await synchronizeInbox();
      const inbox = getInbox();
      const [state] = messages.listCachedStates(inbox.id, 1);
      assert.ok(state);
      messages.setFlag([state.id], 'is_read', true);
      new OperationRepository(database).insert({
        batchId: 'pending',
        accountId,
        payload: { kind: 'update-flags', folderId: inbox.id, uidValidity: inbox.uidValidity ?? '', uids: [state.uid], add: ['\\Seen'], remove: [] },
        executeAt: Date.now() + 60_000,
      });
      mailbox.setFlags('INBOX', [state.uid], ['\\Flagged']);
      await synchronizeInbox();
      const refreshedState = messages.listCachedStates(inbox.id, 1).find((candidate) => candidate.uid === state.uid);
      assert.equal(refreshedState?.isRead, true);
      assert.equal(getInbox().unreadCount, 1);
    });

    it('抓取摘要与正文不会把邮件变成已读，并能处理编码与内嵌图片', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      const richMail = await composeRawMail({
        subject: '秋季展览邀请函',
        html: '<style>p{color:red}</style><p>诚邀您出席 <b>秋季展览</b></p><img src="cid:poster@volant">',
        text: '诚邀您出席秋季展览',
        attachments: [
          { filename: '展览 海报.png', content: Buffer.alloc(3000, 1), contentType: 'image/png', cid: 'poster@volant' },
          { filename: '日程安排（终版）.pdf', content: Buffer.alloc(9000, 2), contentType: 'application/pdf' },
        ],
      });
      mailbox.addMessage('INBOX', { raw: richMail });
      // GBK 正文却声明 gb2312，是国内旧系统最常见的写法
      mailbox.addMessage('INBOX', {
        raw: Buffer.concat([
          Buffer.from('Subject: =?gb2312?B?1tjSqs2o1qo=?=\r\nContent-Type: text/plain; charset=gb2312\r\nContent-Transfer-Encoding: 8bit\r\n\r\n', 'latin1'),
          Buffer.from([0xc7, 0xeb, 0xd6, 0xdc, 0x96, 0x7c, 0xb2, 0xe9, 0xca, 0xd5]),
        ]),
      });
      await synchronizeInbox();
      const inbox = getInbox();
      const cachedMessages = messages.listWithoutSnippet(inbox.id, 10);
      const lock = await client.getMailboxLock('INBOX');
      const snippets = await loadSnippets(client, cachedMessages);
      const legacyMessage = cachedMessages.find((message) => message.subject === '重要通知');
      const richMessage = cachedMessages.find((message) => message.subject === '秋季展览邀请函');
      assert.ok(legacyMessage && richMessage);
      const richBody = await loadBody(client, richMessage);
      const legacyLoadedBody = await loadBody(client, legacyMessage);
      lock.release();

      assert.equal(snippets.get(richMessage.id), '诚邀您出席秋季展览');
      assert.match(richBody?.html ?? '', /诚邀您出席 <b>秋季展览<\/b>/);
      const attachments = messages.listAttachments(richMessage.id);
      assert.deepEqual(
        attachments.map(({ fileName, isInline }) => ({ fileName, isInline })),
        [
          { fileName: '展览 海报.png', isInline: true },
          { fileName: '日程安排（终版）.pdf', isInline: false },
        ],
      );
      assert.ok(Math.abs((attachments[1]?.sizeBytes ?? 0) - 9000) < 200, `估算大小 ${attachments[1]?.sizeBytes}`);

      assert.equal(legacyLoadedBody?.text?.startsWith('请周'), true);
      assert.equal(sandbox.mailbox(USER.email).listMessages('INBOX').every((message) => !message.flags.includes('\\Seen')), true);
    });

    it('读取中文文件夹名并识别角色', async () => {
      const mailbox = sandbox.mailbox(USER.email);
      mailbox.createMailbox(encodeMailboxName('项目/航线'));
      folders.replaceTree(accountId, toFolderDescriptors(await client.list()));
      const paths = folders.listByAccount(accountId).map((folder) => folder.path);
      assert.ok(paths.includes('项目/航线'), paths.join(' | '));
      assert.equal(folders.findByRole(accountId, 'sent')?.path, 'Sent');
    });
  });
}

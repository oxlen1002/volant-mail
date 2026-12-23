import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type {
  AccountDto,
  FolderDto,
  FolderRole,
  MessageDetailDto,
  MessagePageDto,
  OperationReceiptDto,
  RemoteSearchResultDto,
  ServerEvent,
} from '@volant/shared/contracts';
import { buildAccountRequest } from '../support/api-client.ts';
import { composeRawMail, type MailFixture } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const STANDARD_USER = { email: 'lin@sandbox.test', password: 'sandbox-code', displayName: '林舟' };
/** 没有 MOVE 与归档文件夹，也不报告 UIDNEXT：把国内邮箱服务器缺少的东西集中到一台上 */
const LEGACY_USER = { email: 'lin@legacy.test', password: 'sandbox-code', displayName: '林舟', layout: 'qq' as const };

describe('邮件操作', () => {
  let standardSandbox: MailSandbox;
  let legacySandbox: MailSandbox;
  let app: TestApplication;
  let account: AccountDto;

  before(async () => {
    [standardSandbox, legacySandbox] = await Promise.all([
      startMailSandbox({ users: [STANDARD_USER] }),
      startMailSandbox({ users: [LEGACY_USER], plugins: ['ID', 'SPECIAL-USE'], omitsUidNext: true }),
    ]);
  });

  after(async () => {
    await Promise.all([standardSandbox.stop(), legacySandbox.stop()]);
  });

  beforeEach(async () => {
    for (const { imapServer } of [standardSandbox, legacySandbox]) {
      imapServer.control.reset();
      imapServer.script.clear();
    }
    app = await startTestApplication();
  });

  afterEach(async () => {
    await app.stop();
  });

  async function deliver(sandbox: MailSandbox, email: string, fixtures: MailFixture[], folder = 'INBOX'): Promise<void> {
    for (const [index, fixture] of fixtures.entries()) {
      sandbox.mailbox(email).addMessage(folder, {
        raw: await composeRawMail(fixture),
        internaldate: new Date(Date.now() - (fixtures.length - index) * 60_000),
      });
    }
  }

  async function connectStandardAccount(fixtures: MailFixture[]): Promise<void> {
    await deliver(standardSandbox, STANDARD_USER.email, fixtures);
    account = await connectAccount(app, standardSandbox, STANDARD_USER);
  }

  function readServerSubjects(folder: string, sandbox = standardSandbox, email = STANDARD_USER.email): string[] {
    return sandbox
      .mailbox(email)
      .listMessages(folder, { raw: true })
      .map(({ raw }) => {
        const [, encodedSubject = ''] = /^Subject: (.*)$/m.exec(raw?.toString('utf8') ?? '') ?? [];
        return encodedSubject.trim();
      });
  }

  function readServerFlags(folder = 'INBOX'): string[][] {
    return standardSandbox
      .mailbox(STANDARD_USER.email)
      .listMessages(folder)
      .map((message) => message.flags.filter((flag) => flag !== '\\Recent').sort());
  }

  async function findFolder(role: FolderRole): Promise<FolderDto> {
    const folder = (await app.request<FolderDto[]>('/api/folders')).find((candidate) => candidate.role === role);
    assert.ok(folder, `没有角色为 ${role} 的文件夹`);
    return folder;
  }

  /** 上线之后还有一轮后台检查，等它结束再动手，结果才不会受影响 */
  async function connectAndSettle(sandbox: MailSandbox, user: typeof STANDARD_USER): Promise<AccountDto> {
    const connectedAccount = await connectAccount(app, sandbox, user);
    const isOnlineUpdate = (event: ServerEvent): boolean =>
      event.type === 'account.updated' && event.account.id === connectedAccount.id && event.account.status === 'online';
    await app.waitFor(() => app.events.filter(isOnlineUpdate).length > 1, '上线后的首轮检查结束');
    return connectedAccount;
  }

  it('标记已读与星标：本地立即生效，随后同步到服务器', async () => {
    await connectStandardAccount([{ subject: 'alpha' }, { subject: 'beta' }]);
    const { id } = await app.findMessage('alpha');
    await app.request('/api/messages/flags', { method: 'POST', body: { messageIds: [id], isRead: true, isStarred: true } });

    assert.deepEqual(await app.listSubjects('scope=starred'), ['alpha']);
    assert.deepEqual(await app.listSubjects('scope=unread'), ['beta']);
    assert.equal((await findFolder('inbox')).unreadCount, 1);
    await app.waitFor(() => readServerFlags()[0]?.length === 2, '服务器收到标记');
    assert.deepEqual(readServerFlags(), [['\\Flagged', '\\Seen'], []]);

    await app.request('/api/messages/flags', { method: 'POST', body: { messageIds: [id], isRead: false } });
    await app.waitFor(() => readServerFlags()[0]?.length === 1, '服务器取消已读');
    assert.deepEqual(readServerFlags()[0], ['\\Flagged']);
  });

  it('归档后可以撤销，撤销期内服务器没有任何变化', async () => {
    await connectStandardAccount([{ subject: 'alpha' }]);
    const { id } = await app.findMessage('alpha');
    const receipt = await app.request<OperationReceiptDto>('/api/messages/move', {
      method: 'POST',
      body: { messageIds: [id], target: { kind: 'role', role: 'archive' } },
    });
    assert.deepEqual(await app.listSubjects('scope=inbox'), []);
    assert.equal((await findFolder('inbox')).totalCount, 0);

    await app.request(`/api/operations/${receipt.batchId}`, { method: 'DELETE' });
    assert.deepEqual(await app.listSubjects('scope=inbox'), ['alpha']);
    assert.equal((await findFolder('inbox')).totalCount, 1);
    assert.deepEqual(readServerSubjects('INBOX'), ['alpha']);

    const repeatedUndo = await app.call(`/api/operations/${receipt.batchId}`, { method: 'DELETE' });
    assert.equal(repeatedUndo.code, 'OPERATION_NOT_REVERSIBLE');
  });

  it('归档在服务器上生效后，邮件保留原编号与正文缓存', async () => {
    await connectStandardAccount([{ subject: 'alpha', text: '春江潮水连海平' }]);
    const { id } = await app.findMessage('alpha');
    await app.request<MessageDetailDto>(`/api/messages/${id}`);
    await app.request('/api/messages/move', {
      method: 'POST',
      body: { messageIds: [id], target: { kind: 'role', role: 'archive' } },
    });
    await app.container.operationService.flush();
    assert.deepEqual(readServerSubjects('INBOX'), []);
    assert.deepEqual(readServerSubjects('Archive'), ['alpha']);

    const archived = await app.findMessage('alpha', 'scope=archive');
    assert.equal(archived.id, id);
    assert.equal(archived.folderRole, 'archive');
    const detail = await app.request<MessageDetailDto>(`/api/messages/${id}`);
    assert.match(detail.bodyText ?? '', /春江潮水连海平/);
  });

  it('没有 MOVE 与归档文件夹的服务器：自动创建归档，移动后仍能打开', async () => {
    await deliver(legacySandbox, LEGACY_USER.email, [{ subject: 'alpha' }, { subject: 'beta' }]);
    await connectAccount(app, legacySandbox, LEGACY_USER);
    const { id } = await app.findMessage('alpha');
    await app.request('/api/messages/move', {
      method: 'POST',
      body: { messageIds: [id], target: { kind: 'role', role: 'archive' } },
    });
    await app.container.operationService.flush();
    assert.deepEqual(readServerSubjects('INBOX', legacySandbox, LEGACY_USER.email), ['beta']);
    assert.deepEqual(readServerSubjects('Archive', legacySandbox, LEGACY_USER.email), ['alpha']);

    await app.request('/api/messages/refresh', { method: 'POST', body: { scope: 'archive' } });
    const archived = await app.findMessage('alpha', 'scope=archive');
    const detail = await app.request<MessageDetailDto>(`/api/messages/${archived.id}`);
    assert.match(detail.bodyText ?? '', /正文/);
  });

  it('永久删除只影响选中的邮件', async () => {
    await connectStandardAccount([{ subject: 'alpha' }, { subject: 'beta' }, { subject: 'gamma' }]);
    const targets = await Promise.all(['alpha', 'gamma'].map((subject) => app.findMessage(subject)));
    const receipt = await app.request<OperationReceiptDto>('/api/messages/delete', {
      method: 'POST',
      body: { messageIds: targets.map((message) => message.id) },
    });
    assert.equal(receipt.affectedCount, 2);
    await app.container.operationService.flush();
    assert.deepEqual(readServerSubjects('INBOX'), ['beta']);
    assert.deepEqual(await app.listSubjects('scope=all-mail'), ['beta']);
  });

  it('全部已读覆盖尚未缓存到本地的旧邮件，但不影响之后到达的新邮件', async () => {
    await connectStandardAccount(Array.from({ length: 230 }, (_, index) => ({ subject: `mail-${index}` })));
    assert.equal((await findFolder('inbox')).unreadCount, 230);
    await app.request('/api/messages/mark-all-read', { method: 'POST', body: { scope: 'inbox' } });
    assert.equal((await findFolder('inbox')).unreadCount, 0);
    await app.waitFor(() => readServerFlags().every((flags) => flags.includes('\\Seen')), '服务器全部标为已读');

    await deliver(standardSandbox, STANDARD_USER.email, [{ subject: 'later' }]);
    await app.waitForEvent('messages.received', (event) => event.messages[0]?.subject === 'later');
    assert.deepEqual(await app.listSubjects('scope=unread'), ['later']);
  });

  it('离线时点“全部已读”，期间到达的新邮件不受影响；服务器不报告 UIDNEXT 时也一样', async () => {
    for (const [sandbox, user] of [
      [standardSandbox, STANDARD_USER],
      [legacySandbox, LEGACY_USER],
    ] as const) {
      await deliver(sandbox, user.email, Array.from({ length: 205 }, (_, index) => ({ subject: `mail-${index}` })));
      const { id: accountId } = await connectAndSettle(sandbox, user);
      await sandbox.suspendImap();
      await app.request('/api/messages/mark-all-read', { method: 'POST', body: { scope: 'inbox', accountId } });
      assert.deepEqual(await app.listSubjects(`scope=unread&accountId=${accountId}`), []);

      await deliver(sandbox, user.email, [{ subject: 'later' }]);
      await sandbox.resumeImap();
      await app.request(`/api/accounts/${accountId}/sync`, { method: 'POST' });
      const readUnreadUids = (): number[] =>
        sandbox
          .mailbox(user.email)
          .listMessages('INBOX')
          .filter(({ flags }) => !flags.includes('\\Seen'))
          .map(({ uid }) => uid);
      // 最早的 5 封从未下载到本地，同样要标为已读
      await app.waitFor(() => readUnreadUids().length === 1, '服务器只剩一封未读');
      assert.deepEqual(readUnreadUids(), [206]);
      assert.deepEqual(await app.listSubjects(`scope=unread&accountId=${accountId}`), ['later']);
    }
  });

  it('首次同步还没结束时的操作同样会送到服务器', async () => {
    // 第二批邮件头迟迟不到，此时第一批已经显示在界面上
    standardSandbox.imapServer.script.add({ on: 'command', command: 'FETCH', nth: 2, times: 1, delay: 1000, run: true });
    await deliver(standardSandbox, STANDARD_USER.email, Array.from({ length: 60 }, (_, index) => ({ subject: `mail-${index}` })));
    await app.request('/api/accounts', { method: 'POST', body: buildAccountRequest(standardSandbox, STANDARD_USER) });
    const { id } = await app.waitFor(async () => (await app.listMessages('scope=inbox'))[0], '第一批邮件出现');
    await app.request('/api/messages/flags', { method: 'POST', body: { messageIds: [id], isRead: true } });
    assert.equal(app.events.some((event) => event.type === 'account.updated' && event.account.status === 'online'), false, '此时应当还在首次同步');

    await app.waitFor(() => readServerFlags().at(-1)?.includes('\\Seen'), '服务器收到标记');
    assert.equal(app.events.some((event) => event.type === 'operation.failed'), false);
    assert.equal((await findFolder('inbox')).unreadCount, 59);
  });

  it('读取正文时别处恰好改了标记，预览与正文照常显示', async () => {
    // 服务器把“标记变了”的通知插在正文之后、命令结束之前
    standardSandbox.imapServer.script.add({
      on: 'response',
      command: 'UID FETCH',
      untagged: false,
      before: '* 1 FETCH (UID 1 FLAGS (\\Seen))\r\n',
    });
    await connectStandardAccount([{ subject: 'alpha', text: '周五下午三点开会' }]);
    const { id } = await app.findMessage('alpha');
    const detail = await app.request<MessageDetailDto>(`/api/messages/${id}`);
    assert.match(detail.bodyText ?? '', /周五下午三点开会/);
    await app.waitFor(async () => (await app.findMessage('alpha')).snippet === '周五下午三点开会', '预览出现');
  });

  it('后台检查只重新同步有变化的文件夹，没有变化时不惊动界面；服务器不报告 UIDNEXT 时也一样', async () => {
    for (const [sandbox, user, sentPath] of [
      [standardSandbox, STANDARD_USER, 'Sent'],
      [legacySandbox, LEGACY_USER, 'Sent Messages'],
    ] as const) {
      const { id: accountId } = await connectAndSettle(sandbox, user);
      const openedFolders: Array<string | null> = [];
      const recordOpening = ({ type, session }: { type: string; session: { mailbox: string | null } }): void => {
        if (type === 'select') {
          openedFolders.push(session.mailbox);
        }
      };
      sandbox.imapServer.on('session', recordOpening);
      const checkForChanges = async (): Promise<ServerEvent[]> => {
        const since = app.events.length;
        await app.request(`/api/accounts/${accountId}/sync`, { method: 'POST' });
        await app.waitForEvent('account.updated', ({ account: { id } }) => id === accountId, { since });
        return app.events.slice(since);
      };

      const idleEvents = await checkForChanges();
      assert.equal(openedFolders.includes(sentPath), false, `${sentPath} 没有变化，不该重新同步`);
      // 垃圾邮件、已删除等文件夹从未打开过，没有旧的 UIDNEXT 可比，不能因此当成有变化
      assert.equal(idleEvents.some(({ type }) => type === 'folders.changed'), false, '没有变化，不该让界面刷新文件夹');
      await deliver(sandbox, user.email, [{ subject: 'sent elsewhere' }], sentPath);
      await checkForChanges();
      assert.equal(openedFolders.includes(sentPath), true, `${sentPath} 多了一封，应当重新同步`);
      assert.deepEqual(await app.listSubjects(`scope=sent&accountId=${accountId}`), ['sent elsewhere']);
      sandbox.imapServer.off('session', recordOpening);
    }
  });

  it('服务器重建文件夹后，排队中的删除会作废，不会误删编号相同的其他邮件', async () => {
    await connectStandardAccount([{ subject: 'alpha' }]);
    const { id } = await app.findMessage('alpha');
    await app.request('/api/messages/delete', { method: 'POST', body: { messageIds: [id] } });
    standardSandbox.mailbox(STANDARD_USER.email).resetUidValidity('INBOX');
    await app.container.operationService.flush();
    const event = await app.waitForEvent('operation.failed');
    assert.equal(event.failure.code, 'MESSAGE_NOT_FOUND');
    assert.deepEqual(readServerSubjects('INBOX'), ['alpha']);
  });

  it('断网时照常操作，恢复连接后自动补上', async () => {
    await connectStandardAccount([{ subject: 'alpha' }, { subject: 'beta' }]);
    const { id } = await app.findMessage('alpha');
    await standardSandbox.suspendImap();
    await app.waitForEvent('account.updated', (event) => event.account.status === 'offline');
    await app.request('/api/messages/flags', { method: 'POST', body: { messageIds: [id], isRead: true } });
    await app.request('/api/messages/move', {
      method: 'POST',
      body: { messageIds: [id], target: { kind: 'role', role: 'trash' } },
    });
    await app.container.operationService.flush();
    assert.deepEqual(await app.listSubjects('scope=inbox'), ['beta']);

    await standardSandbox.resumeImap();
    await app.request(`/api/accounts/${account.id}/sync`, { method: 'POST' });
    await app.waitFor(() => readServerSubjects('Trash').length === 1, '服务器收到排队的移动');
    assert.deepEqual(readServerSubjects('INBOX'), ['beta']);
    assert.deepEqual(readServerFlags('Trash'), [['\\Seen']]);
  });

  it('新邮件由服务器推送到达；连接被切断后自动重连并补收，同样会提醒', async () => {
    await connectStandardAccount([]);
    await deliver(standardSandbox, STANDARD_USER.email, [{ subject: 'pushed', text: '服务器推送' }]);
    const pushed = await app.waitForEvent('messages.received');
    assert.equal(pushed.messages[0]?.snippet, '服务器推送');

    standardSandbox.dropImapSessions();
    await deliver(standardSandbox, STANDARD_USER.email, [{ subject: 'missed', text: '断线期间到达' }]);
    const missed = await app.waitForEvent('messages.received', ({ messages }) => messages[0]?.subject === 'missed');
    assert.deepEqual([missed.receivedCount, missed.messages[0]?.snippet], [1, '断线期间到达']);
    assert.deepEqual(await app.listSubjects('scope=inbox'), ['missed', 'pushed']);
  });

  it('把旧邮件移回收件箱不会当成新邮件通知', async () => {
    await connectStandardAccount([]);
    standardSandbox.mailbox(STANDARD_USER.email).addMessage('INBOX', {
      raw: await composeRawMail({ subject: 'vintage' }),
      internaldate: new Date('2020-05-01T08:00:00Z'),
    });
    await app.waitFor(async () => (await app.listSubjects('scope=inbox')).includes('vintage'), '旧邮件出现');
    await deliver(standardSandbox, STANDARD_USER.email, [{ subject: 'fresh' }]);
    const event = await app.waitForEvent('messages.received');
    assert.deepEqual(event.messages.map((message) => message.subject), ['fresh']);
  });

  it('首次只取最近的邮件，滚动到底继续加载；翻页不重复不遗漏', async () => {
    await connectStandardAccount(Array.from({ length: 230 }, (_, index) => ({ subject: `mail-${index}` })));
    const collectSubjects = async (): Promise<{ subjects: string[]; hasOlderOnServer: boolean }> => {
      const subjects: string[] = [];
      let cursor: string | null = null;
      for (;;) {
        const page: MessagePageDto = await app.request<MessagePageDto>(
          `/api/messages?scope=inbox&limit=70${cursor ? `&cursor=${cursor}` : ''}`,
        );
        subjects.push(...page.items.map((message) => message.subject));
        cursor = page.nextCursor;
        if (!cursor) {
          return { subjects, hasOlderOnServer: page.hasOlderOnServer };
        }
      }
    };
    const firstWindow = await collectSubjects();
    assert.equal(firstWindow.subjects.length, 200);
    assert.equal(new Set(firstWindow.subjects).size, 200);
    assert.equal(firstWindow.hasOlderOnServer, true);

    await app.request('/api/messages/load-older', { method: 'POST', body: { scope: 'inbox' } });
    const everything = await collectSubjects();
    assert.equal(new Set(everything.subjects).size, 230);
    assert.equal(everything.hasOlderOnServer, false);
  });

  it('本地搜索支持中文与限定词；服务器搜索能找到更早的邮件', async () => {
    const recentMails = Array.from({ length: 205 }, (_, index) => ({ subject: `mail-${index}` }));
    await connectStandardAccount([
      { subject: 'harbor contract', text: 'lighthouse keeper' },
      ...recentMails,
      { subject: '关于季度预算的讨论', from: '沈青 <shen@sandbox.test>', text: '附上最新的预算表' },
    ]);
    assert.deepEqual(await app.listSubjects(`scope=all-mail&search=${encodeURIComponent('季度预算')}`), ['关于季度预算的讨论']);
    assert.deepEqual(await app.listSubjects(`scope=all-mail&search=${encodeURIComponent('from:沈青')}`), ['关于季度预算的讨论']);
    assert.deepEqual(await app.listSubjects('scope=all-mail&search=lighthouse'), []);

    const result = await app.request<RemoteSearchResultDto>('/api/messages/remote-search', {
      method: 'POST',
      body: { search: 'lighthouse', scope: 'all-mail' },
    });
    assert.deepEqual(result.items.map((message) => message.subject), ['harbor contract']);
  });

  it('附件：大小文件都能完整下载，危险类型强制下载，中文文件名不乱码', async () => {
    const largeContent = Buffer.alloc(1_600_000, 'volant-attachment-');
    await connectStandardAccount([
      {
        subject: 'files',
        html: '<p>请看附件</p>',
        attachments: [
          { filename: '季度报告.pdf', content: Buffer.from('%PDF-1.7 demo'), contentType: 'application/pdf' },
          { filename: 'photo.svg', content: '<svg onload="alert(1)"/>', contentType: 'image/svg+xml' },
          { filename: 'archive.bin', content: largeContent, contentType: 'application/octet-stream' },
        ],
      },
    ]);
    const { id, hasAttachments } = await app.findMessage('files');
    assert.equal(hasAttachments, true);
    const { attachments } = await app.request<MessageDetailDto>(`/api/messages/${id}`);
    const download = (fileName: string): Promise<Response> => {
      const attachment = attachments.find((candidate) => candidate.fileName === fileName);
      return app.fetchRaw(`/api/messages/${id}/attachments/${attachment?.id}/content`);
    };

    const report = await download('季度报告.pdf');
    assert.equal(report.headers.get('content-type'), 'application/pdf');
    assert.match(report.headers.get('content-disposition') ?? '', /^inline; .*filename\*=UTF-8''%E5%AD%A3%E5%BA%A6/);
    assert.equal(await report.text(), '%PDF-1.7 demo');

    const vectorImage = await download('photo.svg');
    assert.equal(vectorImage.headers.get('content-type'), 'application/octet-stream');
    assert.match(vectorImage.headers.get('content-disposition') ?? '', /^attachment;/);
    assert.match(vectorImage.headers.get('content-security-policy') ?? '', /sandbox/);

    const archive = await download('archive.bin');
    assert.ok(largeContent.equals(Buffer.from(await archive.arrayBuffer())), '大附件内容应逐字节一致');

    const source = await app.fetchRaw(`/api/messages/${id}/source`);
    assert.match(source.headers.get('content-disposition') ?? '', /files\.eml/);
    assert.match(await source.text(), /^Subject: files\r?$/m);
  });

  it('大附件传到一半服务器漏答时换一条连接续传，内容仍然完整', async () => {
    const content = Buffer.alloc(1_600_000, 'volant-resumed-download-');
    await connectStandardAccount([
      { subject: 'large', attachments: [{ filename: 'archive.bin', content, contentType: 'application/octet-stream' }] },
    ]);
    const { id } = await app.findMessage('large');
    const { attachments } = await app.request<MessageDetailDto>(`/api/messages/${id}`);
    const isSecondBlock = ({ data }: { data: string }): boolean => /BODY\.PEEK\[2\]<524288\./.test(data);
    const omission = standardSandbox.imapServer.script.add({
      on: 'command',
      command: ['UID FETCH'],
      when: isSecondBlock,
      // ImapFlow 自己会在同一条连接上问三次，三次都没有内容才算中断
      times: 3,
      send: '$TAG OK FETCH completed\r\n',
    });

    const archive = await app.fetchRaw(`/api/messages/${id}/attachments/${attachments[0]?.id}/content`);
    assert.ok(content.equals(Buffer.from(await archive.arrayBuffer())));
    assert.equal(omission.hits, 3, '应当确实经历过一次中断');
  });
});

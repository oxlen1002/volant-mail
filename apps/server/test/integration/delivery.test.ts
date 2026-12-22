import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, DraftAttachmentDto, DraftDto, MessageDetailDto, UpdateDraftBody } from '@volant/shared/contracts';
import { DraftRepository } from '../../src/database/repositories/draft-repository.ts';
import { composeRawMail, type MailFixture } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

/** 服务器不会自动存档，对应网易、QQ 等 */
const SENDER = { email: 'lin@sandbox.test', password: 'sandbox-code', displayName: '林舟' };
/** 经 SMTP 发出的邮件由服务器存入“已发送”，对应 Gmail、Outlook */
const AUTO_SAVING_SENDER = { email: 'lin@autosave.test', password: 'sandbox-code', displayName: '林舟', savesSentCopy: true };
const RECIPIENT = { email: 'zhou@sandbox.test', password: 'sandbox-code', displayName: '周牧' };
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('写信与发送', () => {
  let sandbox: MailSandbox;
  let app: TestApplication;
  let account: AccountDto;

  before(async () => {
    sandbox = await startMailSandbox({ users: [SENDER, AUTO_SAVING_SENDER, RECIPIENT] });
  });

  after(async () => {
    await sandbox.stop();
  });

  beforeEach(async () => {
    sandbox.imapServer.control.reset();
    sandbox.smtpFault = null;
    sandbox.acceptedMessages.length = 0;
    app = await startTestApplication();
    await app.request('/api/preferences', { method: 'PATCH', body: { undoSendSeconds: 0 } });
  });

  afterEach(async () => {
    await app.stop();
  });

  async function deliverToSender(fixture: MailFixture): Promise<void> {
    sandbox.mailbox(SENDER.email).addMessage('INBOX', { raw: await composeRawMail(fixture) });
  }

  async function createDraft(changes: UpdateDraftBody = {}): Promise<DraftDto> {
    const draft = await app.request<DraftDto>('/api/drafts', {
      method: 'POST',
      body: { mode: 'new', accountId: account.id, sourceMessageId: null },
    });
    return app.request<DraftDto>(`/api/drafts/${draft.id}`, {
      method: 'PATCH',
      body: {
        to: [{ name: '周牧', address: RECIPIENT.email }],
        subject: '你好',
        bodyHtml: '<p>见字如面</p>',
        ...changes,
      },
    });
  }

  function send(draftId: string): Promise<DraftDto> {
    return app.request<DraftDto>(`/api/drafts/${draftId}/send`, { method: 'POST' });
  }

  function upload(draftId: string, fileName: string, content: Buffer, contentType: string, isInline = false): Promise<DraftAttachmentDto> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(content)], { type: contentType }), fileName);
    return app.request<DraftAttachmentDto>(`/api/drafts/${draftId}/attachments?inline=${isInline}`, { method: 'POST', body: form });
  }

  function readSentCopies(email = SENDER.email): string[] {
    return sandbox
      .mailbox(email)
      .listMessages('Sent', { raw: true })
      .map(({ raw }) => raw?.toString('utf8') ?? '');
  }

  async function waitForFailure(draftId: string): Promise<DraftDto> {
    const event = await app.waitForEvent('draft.updated', ({ draft }) => draft.id === draftId && draft.status === 'failed');
    return event.draft;
  }

  it('收件人收到完整内容；密送名单不外泄，只保留在自己的副本里', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    const draft = await createDraft({ bcc: [{ name: '', address: 'secret@elsewhere.test' }] });
    await upload(draft.id, '合同 终稿.txt', Buffer.from('附件内容'), 'text/plain');
    await send(draft.id);
    await app.waitForEvent('draft.sent', (event) => event.draftId === draft.id);

    const [delivered] = sandbox.acceptedMessages;
    assert.deepEqual(delivered?.recipients, [RECIPIENT.email, 'secret@elsewhere.test']);
    assert.doesNotMatch(delivered?.raw.toString('utf8') ?? '', /secret@elsewhere\.test/);
    assert.deepEqual(await app.request<DraftDto[]>('/api/drafts'), []);

    await app.waitFor(() => readSentCopies().length === 1, '已发送副本');
    assert.match(readSentCopies()[0] ?? '', /^Bcc: secret@elsewhere\.test/m);
    await app.waitFor(async () => (await app.listSubjects('scope=sent')).length === 1, '已发送列表');
    const sentMessage = await app.findMessage('你好', 'scope=sent');
    const detail = await app.request<MessageDetailDto>(`/api/messages/${sentMessage.id}`);
    assert.match(detail.bodyHtml ?? '', /见字如面/);
    assert.equal(detail.isRead, true);
    assert.deepEqual(detail.bcc.map((recipient) => recipient.address), ['secret@elsewhere.test']);
    assert.deepEqual(detail.attachments.map((attachment) => attachment.fileName), ['合同 终稿.txt']);
  });

  it('服务器已自动存档时不会再存第二份', async () => {
    account = await connectAccount(app, sandbox, AUTO_SAVING_SENDER);
    const draft = await createDraft();
    await send(draft.id);
    await app.waitForEvent('draft.sent');
    await app.container.sentArchive.flush();
    assert.equal(readSentCopies(AUTO_SAVING_SENDER.email).length, 1);
    assert.deepEqual(await app.listSubjects('scope=sent'), ['你好']);
  });

  it('撤回期内可以取消发送并继续编辑', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    await app.request('/api/preferences', { method: 'PATCH', body: { undoSendSeconds: 5 } });
    const draft = await createDraft();
    const queued = await send(draft.id);
    assert.equal(queued.status, 'queued');
    const locked = await app.call(`/api/drafts/${draft.id}`, { method: 'PATCH', body: { subject: '改一下' } });
    assert.equal(locked.code, 'DRAFT_NOT_EDITABLE');

    const cancelled = await app.request<DraftDto>(`/api/drafts/${draft.id}/cancel-send`, { method: 'POST' });
    assert.equal(cancelled.status, 'editing');
    await app.request(`/api/drafts/${draft.id}`, { method: 'PATCH', body: { subject: '改一下' } });
    assert.equal(sandbox.acceptedMessages.length, 0);
  });

  it('授权失败、拒收、内容被拒分别给出对应原因，修改后可以重发', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    const scenarios = [
      { stage: 'auth', code: 535, message: '5.7.8 authentication failed', expected: 'MAIL_AUTH_FAILED' },
      { stage: 'recipient', code: 550, message: '5.1.1 user unknown', expected: 'MAIL_RECIPIENT_REJECTED' },
      { stage: 'data', code: 554, message: '5.7.1 spam content', expected: 'MAIL_MESSAGE_REJECTED' },
    ] as const;
    for (const { stage, code, message, expected } of scenarios) {
      sandbox.smtpFault = { stage, code, message };
      const draft = await createDraft();
      await send(draft.id);
      const failed = await waitForFailure(draft.id);
      assert.equal(failed.failure?.code, expected);
      assert.match(failed.failure?.detail ?? '', new RegExp(message.slice(0, 5).replaceAll('.', '\\.')));

      sandbox.smtpFault = null;
      sandbox.acceptedMessages.length = 0;
      await send(draft.id);
      await app.waitForEvent('draft.sent', (event) => event.draftId === draft.id);
      assert.equal(sandbox.acceptedMessages.length, 1);
    }
  });

  it('还没连上服务器就失败的邮件自动重试；内容传输中断的绝不自动重发', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    sandbox.smtpFault = { stage: 'connect', code: 421, message: 'try later', shouldDisconnect: true };
    const retried = await createDraft({ subject: 'retry' });
    await send(retried.id);
    const waiting = await app.waitForEvent(
      'draft.updated',
      ({ draft }) => draft.id === retried.id && draft.status === 'queued' && draft.failure !== null,
    );
    assert.equal(waiting.draft.failure?.code, 'MAIL_NETWORK_UNREACHABLE');
    assert.ok((waiting.draft.sendAt ?? 0) > Date.now());

    sandbox.smtpFault = { stage: 'data', code: 0, message: '', shouldDisconnect: true };
    const interrupted = await createDraft({ subject: 'interrupted' });
    await send(interrupted.id);
    assert.equal((await waitForFailure(interrupted.id)).failure?.code, 'DELIVERY_UNCERTAIN');

    // 恢复连接会触发补发，只应包含确定没有寄出的那一封
    sandbox.smtpFault = null;
    app.container.coordinator.synchronizeNow(account.id);
    await app.container.coordinator.restart(account.id);
    await app.waitForEvent('draft.sent', (event) => event.draftId === retried.id);
    assert.deepEqual(sandbox.acceptedMessages.map(({ raw }) => /^Subject: (.*)\r$/m.exec(raw.toString('utf8'))?.[1]), ['retry']);
  });

  it('部分收件人不存在时其余人照常收到，并列出被拒收的地址', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    const draft = await createDraft({
      to: [
        { name: '', address: RECIPIENT.email },
        { name: '', address: 'unknown@sandbox.test' },
      ],
    });
    await send(draft.id);
    const event = await app.waitForEvent('draft.sent');
    assert.deepEqual(event.rejectedRecipients, ['unknown@sandbox.test']);
    assert.equal(sandbox.mailbox(RECIPIENT.email).listMessages('INBOX').length, 1);
  });

  it('回复全部：排除自己、延续会话、保留引用里的内嵌图片，并标记原邮件为已回复', async () => {
    await deliverToSender({
      subject: '行程',
      messageId: '<origin@sandbox.test>',
      references: '<root@sandbox.test>',
      to: `林舟 <${SENDER.email}>, 陈默 <chen@sandbox.test>`,
      cc: '苏晚 <su@sandbox.test>',
      html: '<p>请看<img src="cid:map@sandbox"></p>',
      attachments: [
        { filename: 'map.png', content: TINY_PNG, contentType: 'image/png', cid: 'map@sandbox' },
        { filename: 'plan.txt', content: '不应随回复带上' },
      ],
    });
    account = await connectAccount(app, sandbox, SENDER);
    const source = await app.findMessage('行程');
    const reply = await app.request<DraftDto>('/api/drafts', {
      method: 'POST',
      body: { mode: 'reply-all', accountId: null, sourceMessageId: source.id },
    });
    assert.equal(reply.subject, 'Re: 行程');
    assert.deepEqual(reply.to.map(({ address }) => address), [RECIPIENT.email, 'chen@sandbox.test']);
    assert.deepEqual(reply.cc.map(({ address }) => address), ['su@sandbox.test']);
    assert.deepEqual(reply.attachments.map(({ fileName, isInline }) => [fileName, isInline]), [['map.png', true]]);
    assert.match(reply.bodyHtml, /class="volant-quote"/);

    await send(reply.id);
    await app.waitForEvent('draft.sent');
    const raw = sandbox.acceptedMessages[0]?.raw.toString('utf8') ?? '';
    assert.match(raw, /^In-Reply-To: <origin@sandbox\.test>/m);
    assert.match(raw, /^References: <root@sandbox\.test>\s+<origin@sandbox\.test>/m);
    assert.match(raw, /^Content-Id: <map@sandbox>/im);
    await app.waitFor(
      () => sandbox.mailbox(SENDER.email).listMessages('INBOX')[0]?.flags.includes('\\Answered'),
      '服务器记录已回复',
    );
    assert.equal((await app.findMessage('行程')).isAnswered, true);
  });

  it('转发会带上全部附件', async () => {
    await deliverToSender({ subject: '资料', attachments: [{ filename: '清单.txt', content: '一二三' }] });
    account = await connectAccount(app, sandbox, SENDER);
    const source = await app.findMessage('资料');
    const forward = await app.request<DraftDto>('/api/drafts', {
      method: 'POST',
      body: { mode: 'forward', accountId: null, sourceMessageId: source.id },
    });
    assert.equal(forward.subject, 'Fwd: 资料');
    assert.deepEqual(forward.attachments.map(({ fileName }) => fileName), ['清单.txt']);
    await app.request(`/api/drafts/${forward.id}`, { method: 'PATCH', body: { to: [{ name: '', address: RECIPIENT.email }] } });
    await send(forward.id);
    await app.waitForEvent('draft.sent');
    assert.match(sandbox.acceptedMessages[0]?.raw.toString('utf8') ?? '', /5LiA5LqM5LiJ/);
  });

  it('续写服务器上的草稿：重复打开沿用同一份，发出后清理原草稿', async () => {
    sandbox.mailbox(SENDER.email).addMessage('Drafts', {
      raw: await composeRawMail({ subject: '未写完', from: `林舟 <${SENDER.email}>`, to: `周牧 <${RECIPIENT.email}>` }),
      flags: ['\\Draft', '\\Seen'],
    });
    account = await connectAccount(app, sandbox, SENDER);
    await app.waitFor(async () => (await app.listSubjects('scope=drafts')).length === 1, '草稿箱同步');
    const source = await app.findMessage('未写完', 'scope=drafts');
    const body = { mode: 'edit', accountId: null, sourceMessageId: source.id };
    const opened = await app.request<DraftDto>('/api/drafts', { method: 'POST', body });
    const reopened = await app.request<DraftDto>('/api/drafts', { method: 'POST', body });
    assert.equal(reopened.id, opened.id);
    assert.deepEqual(opened.to.map(({ address }) => address), [RECIPIENT.email]);

    await send(opened.id);
    await app.waitForEvent('draft.sent');
    await app.container.operationService.flush();
    assert.equal(sandbox.mailbox(SENDER.email).listMessages('Drafts').length, 0);
  });

  it('附件超过上限会被拒绝，且不在磁盘上留下残余', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    const draft = await createDraft();
    await upload(draft.id, 'first.bin', Buffer.alloc(20 * 1024 * 1024), 'application/octet-stream');
    await assert.rejects(upload(draft.id, 'second.bin', Buffer.alloc(6 * 1024 * 1024), 'application/octet-stream'), /ATTACHMENT_TOO_LARGE/);
    const storedFiles = await readdir(path.join(app.dataDir, 'draft-attachments', draft.id));
    assert.equal(storedFiles.length, 1);
    await app.request(`/api/drafts/${draft.id}`, { method: 'DELETE' });
    assert.deepEqual(await readdir(path.join(app.dataDir, 'draft-attachments')), []);
  });

  it('没有收件人或地址不合法时不会进入发送队列', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    const withoutRecipient = await createDraft({ to: [] });
    assert.equal((await app.call(`/api/drafts/${withoutRecipient.id}/send`, { method: 'POST' })).code, 'RECIPIENT_REQUIRED');
    const invalidRecipient = await createDraft({ to: [{ name: '', address: 'zhou@' }] });
    assert.equal((await app.call(`/api/drafts/${invalidRecipient.id}/send`, { method: 'POST' })).code, 'RECIPIENT_INVALID');
  });

  it('退出时发完撤回期内的邮件；重启后继续排队的邮件，中途退出的交给用户确认', async () => {
    account = await connectAccount(app, sandbox, SENDER);
    await app.request('/api/preferences', { method: 'PATCH', body: { undoSendSeconds: 20 } });
    const closing = await createDraft({ subject: 'closing' });
    await send(closing.id);
    const interrupted = await createDraft({ subject: 'interrupted' });
    const drafts = new DraftRepository(app.container.database);
    const interruptedRecord = drafts.findById(interrupted.id);
    assert.ok(interruptedRecord);
    drafts.save({ ...interruptedRecord, status: 'sending' });
    await app.application.shutdown();
    assert.equal(sandbox.acceptedMessages.length, 1);

    app = await startTestApplication({ dataDir: app.dataDir });
    const [remaining] = await app.request<DraftDto[]>('/api/drafts');
    assert.equal(remaining?.id, interrupted.id);
    assert.equal(remaining?.failure?.code, 'DELIVERY_UNCERTAIN');
    assert.equal(sandbox.acceptedMessages.length, 1);
    assert.equal(readSentCopies().length, 1);
  });
});

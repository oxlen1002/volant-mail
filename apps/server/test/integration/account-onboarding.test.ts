import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, FolderDto, MessagePageDto } from '@volant/shared/contracts';
import { buildAccountRequest } from '../support/api-client.ts';
import { composeRawMail } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const NETEASE_USER = { email: 'lin@163.test', password: 'NETEASECODE12345', displayName: '林舟', layout: 'netease' as const };
const APPLE_USER = { email: 'lin@icloud.test', loginName: 'lin', password: 'abcd-efgh-ijkl-mnop', displayName: '林舟' };
const GMAIL_USER = { email: 'lin@gmail.test', password: 'abcdefghijklmnop', displayName: '林舟' };
const LARK_USER = { email: 'lin@lark.test', password: 'larkclientcode16', displayName: '林舟', layout: 'unmarked' as const };

describe('账户接入', () => {
  let neteaseSandbox: MailSandbox;
  let standardSandbox: MailSandbox;
  let app: TestApplication;

  before(async () => {
    [neteaseSandbox, standardSandbox] = await Promise.all([
      // 与真实的 163/126 一致：没有 IDLE 与 MOVE，不报告 UIDNEXT，登录后不发 ID 就拒绝打开邮箱
      startMailSandbox({
        users: [NETEASE_USER],
        plugins: ['ID', 'UIDPLUS', 'SPECIAL-USE'],
        requiresIdAfterLogin: true,
        omitsUidNext: true,
      }),
      startMailSandbox({ users: [APPLE_USER, GMAIL_USER, LARK_USER] }),
    ]);
  });

  after(async () => {
    await Promise.all([neteaseSandbox.stop(), standardSandbox.stop()]);
  });

  beforeEach(async () => {
    neteaseSandbox.imapServer.control.reset();
    standardSandbox.imapServer.control.reset();
    standardSandbox.smtpFault = null;
    app = await startTestApplication();
  });

  afterEach(async () => {
    await app.stop();
  });

  it('网易：登录后补发 ID，识别中文文件夹，并在没有 IDLE 时收到新邮件', async () => {
    neteaseSandbox.mailbox(NETEASE_USER.email).addMessage('INBOX', { raw: await composeRawMail({ subject: '第一封' }) });
    const account = await connectAccount(app, neteaseSandbox, NETEASE_USER, { providerId: 'netease-163' });

    const folders = await app.request<FolderDto[]>('/api/folders');
    const roleByName = Object.fromEntries(folders.map((folder) => [folder.name, folder.role]));
    assert.equal(roleByName['已发送'], 'sent');
    assert.equal(roleByName['已删除'], 'trash');
    assert.equal(roleByName['垃圾邮件'], 'junk');
    assert.equal(roleByName['草稿箱'], 'drafts');
    assert.equal(roleByName['广告邮件'], null);

    const page = await app.request<MessagePageDto>('/api/messages?scope=inbox');
    assert.deepEqual(page.items.map((message) => message.subject), ['第一封']);

    neteaseSandbox.mailbox(NETEASE_USER.email).addMessage('INBOX', { raw: await composeRawMail({ subject: '第二封' }) });
    await app.request(`/api/accounts/${account.id}/sync`, { method: 'POST' });
    const event = await app.waitForEvent('messages.received');
    assert.equal(event.messages[0]?.subject, '第二封');
    assert.equal(event.messages[0]?.snippet, '正文');
  });

  it('iCloud：自动改用 @ 之前的用户名登录 IMAP，SMTP 仍用完整地址', async () => {
    const account = await connectAccount(app, standardSandbox, APPLE_USER, { providerId: 'icloud' });
    assert.equal(account.status, 'connecting');
    const steps = app.events.flatMap((event) =>
      event.type === 'account.setup-progress' ? [`${event.step}:${event.state}`] : [],
    );
    assert.deepEqual(steps, ['imap:running', 'imap:done', 'folders:running', 'folders:done', 'smtp:running', 'smtp:done']);
  });

  it('Gmail：带空格的应用密码会自动规整', async () => {
    const account = await connectAccount(app, standardSandbox, GMAIL_USER, {
      providerId: 'gmail',
      credential: { kind: 'password', password: ' abcd efgh ijkl mnop ' },
    });
    assert.equal(account.email, GMAIL_USER.email);
  });

  it('飞书：服务器不声明用途时按名称识别文件夹', async () => {
    await connectAccount(app, standardSandbox, LARK_USER, { providerId: 'feishu' });
    const folders = await app.request<FolderDto[]>('/api/folders');
    assert.deepEqual(
      folders.map((folder) => [folder.name, folder.role]),
      [
        ['INBOX', 'inbox'],
        ['草稿箱', 'drafts'],
        ['已发送', 'sent'],
        ['已归档', 'archive'],
        ['垃圾邮件', 'junk'],
        ['已删除', 'trash'],
      ],
    );
  });

  it('授权码错误时给出明确错误码，且不会留下账户', async () => {
    const response = await app.call('/api/accounts', {
      method: 'POST',
      body: buildAccountRequest(standardSandbox, GMAIL_USER, { credential: { kind: 'password', password: 'wrong' } }),
    });
    assert.equal(response.code, 'MAIL_AUTH_FAILED');
    assert.deepEqual(await app.request<AccountDto[]>('/api/accounts'), []);
  });

  it('发信被拒时先报错，用户同意后可以只收信接入', async () => {
    standardSandbox.smtpFault = { stage: 'connect', code: 421, message: 'Service not available', shouldDisconnect: true };
    const body = buildAccountRequest(standardSandbox, GMAIL_USER);
    const response = await app.call('/api/accounts', { method: 'POST', body });
    assert.equal(response.code, 'MAIL_SMTP_BLOCKED');
    assert.deepEqual(await app.request<AccountDto[]>('/api/accounts'), []);

    await connectAccount(app, standardSandbox, GMAIL_USER, { allowReceiveOnly: true });
    assert.equal((await app.request<AccountDto[]>('/api/accounts')).length, 1);
  });

  it('重复添加、公网明文连接、缺少服务器地址都会被拒绝', async () => {
    await connectAccount(app, standardSandbox, GMAIL_USER);
    const duplicate = await app.call('/api/accounts', {
      method: 'POST',
      body: buildAccountRequest(standardSandbox, { ...GMAIL_USER, email: GMAIL_USER.email.toUpperCase() }),
    });
    assert.equal(duplicate.code, 'ACCOUNT_ALREADY_EXISTS');

    const insecure = await app.call('/api/accounts', {
      method: 'POST',
      body: buildAccountRequest(standardSandbox, APPLE_USER, {
        servers: {
          imap: { host: 'mail.example.com', port: 143, security: 'none' },
          smtp: { host: 'mail.example.com', port: 25, security: 'none' },
        },
      }),
    });
    assert.equal(insecure.code, 'INSECURE_ENDPOINT_REJECTED');

    const missing = await app.call('/api/accounts', {
      method: 'POST',
      body: buildAccountRequest(standardSandbox, APPLE_USER, { servers: null }),
    });
    assert.equal(missing.code, 'SERVER_ENDPOINT_REQUIRED');
  });

  it('更换授权码前先验证，填错不影响现有连接', async () => {
    const account = await connectAccount(app, standardSandbox, GMAIL_USER);
    const rejected = await app.call(`/api/accounts/${account.id}/credential`, { method: 'PUT', body: { password: 'wrong' } });
    assert.equal(rejected.code, 'MAIL_AUTH_FAILED');
    const since = app.events.length;
    await app.request(`/api/accounts/${account.id}/credential`, { method: 'PUT', body: { password: GMAIL_USER.password } });
    await app.waitForEvent('account.updated', (event) => event.account.status === 'online', { since });
  });

  it('移除账户会清空本机数据，不影响服务器上的邮件', async () => {
    standardSandbox.mailbox(GMAIL_USER.email).addMessage('INBOX', { raw: await composeRawMail({}) });
    const account = await connectAccount(app, standardSandbox, GMAIL_USER);
    await app.request(`/api/accounts/${account.id}`, { method: 'DELETE' });
    assert.deepEqual(await app.request<AccountDto[]>('/api/accounts'), []);
    assert.deepEqual(await app.request<FolderDto[]>('/api/folders'), []);
    assert.equal((await app.request<MessagePageDto>('/api/messages?scope=all-mail')).items.length, 0);
    assert.equal(standardSandbox.mailbox(GMAIL_USER.email).listMessages('INBOX').length, 1);
  });
});

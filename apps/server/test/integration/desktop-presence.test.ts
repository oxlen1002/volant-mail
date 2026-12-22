import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, DesktopRequestDto, DraftDto } from '@volant/shared/contracts';
import { DesktopPresence } from '../../src/desktop/desktop-presence.ts';
import { connectHostStandIn, type HostStandIn } from '../support/host-stand-in.ts';
import { composeRawMail, type MailFixture } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const USER = { email: 'lin@sandbox.test', password: 'sandbox-code', displayName: '林舟' };

describe('托盘图标与系统通知', () => {
  let sandbox: MailSandbox;
  let app: TestApplication;
  let standIn: HostStandIn;
  let presence: DesktopPresence;
  let requestedActions: string[];

  before(async () => {
    sandbox = await startMailSandbox({ users: [USER] });
  });

  after(async () => {
    await sandbox.stop();
  });

  beforeEach(async () => {
    sandbox.imapServer.control.reset();
    app = await startTestApplication();
    requestedActions = [];
    const connection = connectHostStandIn();
    standIn = connection.standIn;
    presence = new DesktopPresence({
      ...app.container,
      host: connection.host,
      showWindow: () => requestedActions.push('show-window'),
      requestExit: () => requestedActions.push('exit'),
    });
    presence.start();
  });

  afterEach(async () => {
    presence.stop();
    await app.stop();
  });

  async function deliver(fixture: MailFixture): Promise<void> {
    sandbox.mailbox(USER.email).addMessage('INBOX', { raw: await composeRawMail(fixture), internaldate: new Date() });
  }

  function claimRequest(): Promise<DesktopRequestDto | null> {
    return app.request<DesktopRequestDto | null>('/api/desktop/requests/claim', { method: 'POST' });
  }

  it('启动时交代当前状态与开机启动设置', async () => {
    await standIn.waitFor('set-login-item');
    assert.deepEqual(standIn.instructions, [
      { type: 'update-tray', unreadCount: 0, statusText: '还没有添加邮箱' },
      { type: 'set-login-item', isEnabled: false },
    ]);
  });

  it('收到新邮件时通知并更新未读数；点击通知后，界面领到要打开的那一封', async () => {
    await connectAccount(app, sandbox, USER);
    await deliver({ subject: '晚上一起吃饭吗', text: '老地方，七点' });
    const notice = await standIn.waitFor('notify');
    assert.match(notice.text, /^晚上一起吃饭吗\n老地方，七点/);
    await standIn.waitFor('update-tray', ({ unreadCount, statusText }) => unreadCount === 1 && statusText === '1 封未读');

    standIn.report({ type: 'open', messageId: notice.messageId });
    await app.waitForEvent('desktop.requested');
    const request = await claimRequest();
    assert.ok(request?.kind === 'open-message');
    assert.equal(request.message.subject, '晚上一起吃饭吗');
    assert.deepEqual(requestedActions, ['show-window']);
    assert.equal(await claimRequest(), null, '同一个请求只能领取一次');
  });

  it('关闭新邮件通知后不再打扰，未读数照常更新', async () => {
    app.container.preferences.update({ desktopNotifications: false });
    await connectAccount(app, sandbox, USER);
    await deliver({ subject: '订阅周刊' });
    await standIn.waitFor('update-tray', ({ unreadCount }) => unreadCount === 1);
    assert.deepEqual(standIn.list('notify'), []);
  });

  it('只点托盘图标时打开窗口，不附带其他操作', async () => {
    standIn.report({ type: 'open', messageId: null });
    await app.waitFor(() => requestedActions.length > 0, '打开窗口');
    assert.equal(await claimRequest(), null);
  });

  it('从托盘写信与退出', async () => {
    standIn.report({ type: 'compose' });
    await app.waitForEvent('desktop.requested');
    assert.deepEqual(await claimRequest(), { kind: 'compose' });
    standIn.report({ type: 'exit' });
    await app.waitFor(() => requestedActions.includes('exit'), '请求退出');
    assert.deepEqual(requestedActions, ['show-window', 'exit']);
  });

  it('通知里的邮件已经不在时，只打开窗口', async () => {
    standIn.report({ type: 'open', messageId: 404 });
    await app.waitForEvent('desktop.requested');
    assert.equal(await claimRequest(), null);
    assert.deepEqual(requestedActions, ['show-window']);
  });

  it('手动收信但没有新邮件时，也给出回应', async () => {
    await connectAccount(app, sandbox, USER);
    standIn.report({ type: 'synchronize' });
    assert.equal((await standIn.waitFor('notify')).title, '没有新邮件');
  });

  it('邮箱需要重新登录时提醒一次；重连途中不重复，恢复后再次失效才重新提醒', async () => {
    const account = await connectAccount(app, sandbox, USER);
    const publish = (status: AccountDto['status']): void => app.container.events.publish({ type: 'account.updated', account: { ...account, status } });
    for (const status of ['auth-required', 'connecting', 'auth-required'] as const) {
      publish(status);
    }
    assert.equal((await standIn.waitFor('notify')).title, `${USER.email} 需要重新登录`);
    publish('online');
    publish('auth-required');
    presence.explainBackground();
    await standIn.waitFor('notify', ({ title }) => title.includes('后台'));
    assert.equal(standIn.list('notify').filter(({ title }) => title.endsWith('需要重新登录')).length, 2);
  });

  it('有信没有寄出时提醒一次，之后修改这封信不再重复', async () => {
    const draft = { id: 'draft', subject: '报价单', status: 'failed', failure: { message: '收件人地址不存在' } } as DraftDto;
    app.container.events.publish({ type: 'draft.updated', draft });
    app.container.events.publish({ type: 'draft.updated', draft: { ...draft, subject: '报价单（修订）' } });
    presence.explainBackground();
    await standIn.waitFor('notify', ({ title }) => title.includes('后台'));
    assert.deepEqual(
      standIn.list('notify').map(({ title, text }) => [title, text]).slice(0, -1),
      [['有一封邮件没有寄出', '报价单\n收件人地址不存在']],
    );
  });

  it('第一次转入后台时说明一次，以后不再重复', async () => {
    presence.explainBackground();
    presence.explainBackground();
    app.container.preferences.update({ launchesAtLogin: true });
    await standIn.waitFor('set-login-item', ({ isEnabled }) => isEnabled);
    assert.equal(standIn.list('notify').length, 1);
    assert.equal(app.container.preferences.current.isBackgroundExplained, true);
  });

  it('只有桌面程序还在、且用户没有关掉这项设置时才留在后台', async () => {
    assert.equal(presence.staysInBackground, true);
    app.container.preferences.update({ runsInBackground: false });
    assert.equal(presence.staysInBackground, false);
    app.container.preferences.update({ runsInBackground: true });
    standIn.leave();
    await app.waitFor(() => !presence.staysInBackground, '桌面程序离开');
  });
});

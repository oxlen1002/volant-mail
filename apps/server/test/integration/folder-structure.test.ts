import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { FolderDto } from '@volant/shared/contracts';
import { composeRawMail } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const USER = { email: 'lin@folders.test', password: 'folder-structure-code', displayName: '林舟' };

describe('网页端调整文件夹', () => {
  let sandbox: MailSandbox;
  let app: TestApplication;
  let accountId: string;

  before(async () => {
    sandbox = await startMailSandbox({ users: [USER] });
  });

  after(async () => {
    await sandbox.stop();
  });

  beforeEach(async () => {
    sandbox.imapServer.control.reset();
    sandbox.imapServer.script.clear();
    sandbox.mailbox(USER.email).createMailbox('Projects');
    sandbox.mailbox(USER.email).createMailbox('Bills');
    app = await startTestApplication();
    ({ id: accountId } = await connectAccount(app, sandbox, USER));
    await app.waitFor(async () => (await findFolder('Bills')) && (await isIdle()), '首轮检查完成');
  });

  afterEach(async () => {
    await app.stop();
  });

  const findFolder = async (name: string): Promise<FolderDto | undefined> =>
    (await app.request<FolderDto[]>('/api/folders')).find((folder) => folder.name === name);
  const synchronize = (): Promise<unknown> => app.request(`/api/accounts/${accountId}/sync`, { method: 'POST' });
  /** 首轮检查会在后台继续一小会儿，等它结束再改动服务器，避免两次检查合并成一次 */
  const isIdle = async (): Promise<boolean> => {
    const eventCount = app.events.length;
    await new Promise((resolve) => setTimeout(resolve, 150));
    return app.events.length === eventCount;
  };

  it('新建与删除的文件夹会同步过来，其余文件夹照常更新', async () => {
    const mailbox = sandbox.mailbox(USER.email);
    mailbox.deleteMailbox('Projects');
    mailbox.createMailbox('Travel');
    mailbox.addMessage('Bills', { raw: await composeRawMail({ subject: '十二月账单' }) });
    await synchronize();

    await app.waitFor(async () => (await findFolder('Travel')) && !(await findFolder('Projects')), '文件夹结构更新');
    await app.waitFor(async () => (await findFolder('Bills'))?.unreadCount === 1, '其余文件夹的未读数更新');
  });

  it('服务器返回的列表不完整时，保留本地文件夹', async () => {
    sandbox.imapServer.script.add({ on: 'command', command: 'LIST', send: '$TAG OK LIST completed\r\n' });
    await synchronize();
    await app.waitFor(isIdle, '本轮检查结束');
    assert.ok(await findFolder('Projects'));
    assert.ok(await findFolder('INBOX').then((folder) => folder?.role === 'inbox'));
  });

  it('服务器没有文件夹层级（分隔符为空）时照常更新', async () => {
    sandbox.imapServer.script.add({
      on: 'response',
      command: 'LIST',
      untagged: true,
      mutate: (response) => {
        response.attributes[1] = null;
      },
    });
    sandbox.mailbox(USER.email).createMailbox('Travel');
    await synchronize();
    await app.waitFor(() => findFolder('Travel'), '新文件夹出现', 5_000);
  });

  it('服务器不回应登出时，退出不会被拖住', async () => {
    sandbox.imapServer.script.add({ on: 'command', command: 'LOGOUT', drop: true });
    const startedAt = Date.now();
    await app.application.shutdown();
    assert.ok(Date.now() - startedAt < 6_000);
  });
});

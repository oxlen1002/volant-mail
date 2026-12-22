import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, MessageDetailDto } from '@volant/shared/contracts';
import { buildAccountRequest } from '../support/api-client.ts';
import { composeRawMail } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const USER = { email: 'lin@damaged.test', password: 'damaged-mail-code', displayName: '林舟' };
const MAIL_COUNT = 9;
const DAMAGED_UID = 5;
const CONTENT_ITEMS = /ENVELOPE|BODY/;

/** 序号与 UID 在这个信箱里恰好一致，判断范围时不必区分 */
function coversMessage(command: string, uid: number): boolean {
  const [, range = ''] = /FETCH (\S+)/.exec(command) ?? [];
  return range.split(',').some((part) => {
    const [start = '', end = start] = part.split(':');
    return Number(start) <= uid && uid <= (end === '*' ? Number.POSITIVE_INFINITY : Number(end));
  });
}

describe('服务器读不出的邮件', () => {
  let sandbox: MailSandbox;
  let app: TestApplication;

  const rejectFetch = (isAffected: (command: string) => boolean): void => {
    sandbox.imapServer.script.add({
      on: 'command',
      command: ['FETCH', 'UID FETCH'],
      when: ({ data }) => CONTENT_ITEMS.test(data) && isAffected(data),
      send: '$TAG NO [SERVERBUG] Internal error occurred\r\n',
    });
  };

  before(async () => {
    sandbox = await startMailSandbox({ users: [USER] });
  });

  after(async () => {
    await sandbox.stop();
  });

  beforeEach(async () => {
    sandbox.imapServer.control.reset();
    sandbox.imapServer.script.clear();
    for (let index = 1; index <= MAIL_COUNT; index += 1) {
      sandbox.mailbox(USER.email).addMessage('INBOX', { raw: await composeRawMail({ subject: `第 ${index} 封` }) });
    }
    app = await startTestApplication();
  });

  afterEach(async () => {
    await app.stop();
  });

  it('只影响损坏的那一封，其余照常显示、预览与预取', async () => {
    rejectFetch((command) => coversMessage(command, DAMAGED_UID));
    await connectAccount(app, sandbox, USER);

    const subjects = await app.listSubjects('scope=inbox');
    assert.equal(subjects.length, MAIL_COUNT);
    assert.equal(subjects.filter((subject) => subject.includes('暂时无法读取')).length, 1);

    const healthyMessage = await app.findMessage('第 1 封', 'scope=inbox');
    const selectBody = 'SELECT 1 FROM message_bodies WHERE message_id = :messageId';
    await app.waitFor(() => app.container.database.get(selectBody, { messageId: healthyMessage.id }), '其余邮件的正文预取');
    assert.equal((await app.findMessage('第 9 封', 'scope=inbox')).snippet, '正文');
  });

  it('打开损坏的邮件不会报错，也不会把它从列表里删掉', async () => {
    rejectFetch((command) => coversMessage(command, DAMAGED_UID));
    await connectAccount(app, sandbox, USER);
    const [damagedMessage] = (await app.listMessages('scope=inbox')).filter(({ subject }) => subject.includes('暂时无法读取'));
    assert.ok(damagedMessage);
    const detail = await app.request<MessageDetailDto>(`/api/messages/${damagedMessage.id}`);
    assert.deepEqual([detail.isUnreadable, detail.bodyText], [true, '']);
    assert.equal((await app.listSubjects('scope=inbox')).length, MAIL_COUNT);
  });

  it('服务器整体异常时提示离线，而不是显示成空收件箱', async () => {
    rejectFetch(() => true);
    const account = await app.request<AccountDto>('/api/accounts', { method: 'POST', body: buildAccountRequest(sandbox, USER) });
    const event = await app.waitForEvent(
      'account.updated',
      ({ account: updated }) => updated.id === account.id && updated.status === 'offline',
    );
    assert.equal(event.account.failure?.code, 'MAIL_SERVER_ERROR');
  });
});

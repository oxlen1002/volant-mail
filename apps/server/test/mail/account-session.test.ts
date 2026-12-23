import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { FailureInfo } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';
import { pino } from 'pino';
import { AccountSession } from '../../src/mail/imap/account-session.ts';

const USER = { email: 'lin@sandbox.test', password: 'sandbox-code', displayName: '林舟' };

describe('账户连接', () => {
  let sandbox: MailSandbox;

  before(async () => {
    sandbox = await startMailSandbox({ users: [USER] });
  });

  after(async () => {
    await sandbox.stop();
  });

  it('同步时程序自身出错：说明是内部错误而不是服务器的问题，并在日志里留下堆栈', async () => {
    const logLines: string[] = [];
    const failure = await new Promise<FailureInfo | null>((resolve) => {
      const session = new AccountSession(
        {
          resolveConnection: async () => ({
            endpoint: { host: '127.0.0.1', port: sandbox.imapPort, security: 'none' },
            username: USER.email,
            authentication: { kind: 'password', password: USER.password },
            proxyUrl: null,
            traits: getProvider('custom').traits,
          }),
          onConnected: async function saveBrokenState() {
            throw new TypeError('Provided value cannot be bound to SQLite parameter 2.');
          },
          onReady: async () => undefined,
          onInboxActivity: () => undefined,
          onStatusChange: (status, reason) => {
            if (status === 'offline') {
              void session.stop().then(() => resolve(reason));
            }
          },
        },
        pino({ level: 'info' }, { write: (line) => logLines.push(line) }),
      );
      session.start();
    });
    assert.equal(failure?.code, 'INTERNAL_ERROR');
    assert.equal(failure.detail, 'Provided value cannot be bound to SQLite parameter 2.');
    const record = logLines.map((line) => JSON.parse(line)).find(({ code }) => code === 'INTERNAL_ERROR');
    assert.match(record?.err?.stack ?? '', /saveBrokenState/);
  });
});

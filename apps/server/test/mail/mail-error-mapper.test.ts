import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import type { ErrorCode } from '@volant/shared/errors';
import { explainBlockedSmtp, isConnectivityFailure, mapMailError } from '../../src/mail/mail-error-mapper.ts';

/** 文案取自各服务商的真实回复 */
const CASES: Array<{ name: string; error: Record<string, unknown>; expected: ErrorCode }> = [
  {
    name: 'QQ 未开启服务或授权码错误',
    error: { authenticationFailed: true, responseText: 'Login fail. Account is abnormal, service is not open, password is incorrect, login frequency limited, or system is busy.' },
    expected: 'MAIL_AUTH_FAILED',
  },
  { name: '网易登录不安全', error: { responseText: 'SELECT Unsafe Login. Please contact kefu@188.com for help' }, expected: 'MAIL_AUTH_FAILED' },
  { name: '网易 SMTP 授权码错误', error: { code: 'EAUTH', response: '535 Error: authentication failed' }, expected: 'MAIL_AUTH_FAILED' },
  {
    name: 'Gmail 需要应用密码',
    error: { authenticationFailed: true, responseText: 'Application-specific password required: https://support.google.com/accounts/answer/185833 (Failure)' },
    expected: 'MAIL_AUTH_FAILED',
  },
  { name: 'Zoho 未开启 IMAP', error: { authenticationFailed: true, responseText: 'You are yet to enable IMAP for your account.' }, expected: 'MAIL_SERVICE_DISABLED' },
  { name: 'Outlook 未开启 IMAP', error: { responseText: 'User is authenticated but not connected.' }, expected: 'MAIL_SERVICE_DISABLED' },
  {
    name: 'Outlook 停用 SMTP',
    error: { code: 'EAUTH', response: '535 5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled for the Mailbox.' },
    expected: 'MAIL_SMTP_AUTH_DISABLED',
  },
  { name: '域名无法解析', error: { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND imap.example.com' }, expected: 'MAIL_NETWORK_UNREACHABLE' },
  { name: '连接超时', error: { code: 'CONNECT_TIMEOUT' }, expected: 'MAIL_CONNECTION_TIMEOUT' },
  { name: '证书过期', error: { code: 'CERT_HAS_EXPIRED' }, expected: 'MAIL_TLS_FAILED' },
  { name: '证书错误被包装为套接字错误', error: { code: 'ESOCKET', message: 'self-signed certificate in chain' }, expected: 'MAIL_TLS_FAILED' },
  { name: '收件人不存在', error: { code: 'EENVELOPE', responseCode: 550, response: '550 User not found' }, expected: 'MAIL_RECIPIENT_REJECTED' },
  { name: '灰名单要求稍后重试', error: { code: 'EENVELOPE', responseCode: 451, response: '451 greylisted' }, expected: 'MAIL_RATE_LIMITED' },
  { name: '判为垃圾邮件', error: { code: 'EMESSAGE', responseCode: 554, response: '554 DT:SPM' }, expected: 'MAIL_MESSAGE_REJECTED' },
  { name: '下载到一半取不到内容', error: { code: 'DownloadIncomplete', message: 'Message disappeared before the download completed' }, expected: 'MAIL_DOWNLOAD_INTERRUPTED' },
  { name: '未知错误', error: { message: 'something odd' }, expected: 'MAIL_SERVER_ERROR' },
];

describe('邮件错误归类', () => {
  for (const { name, error, expected } of CASES) {
    it(`${name} → ${expected}`, () => {
      assert.equal(mapMailError(error).code, expected);
    });
  }

  it('多地址同时连接失败时取首个具体原因', () => {
    const aggregate = new AggregateError([Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })]);
    assert.equal(mapMailError(aggregate).code, 'MAIL_NETWORK_UNREACHABLE');
  });

  it('本机数据库与程序自身的错误不算到邮件服务器头上', () => {
    const captureError = (run: () => unknown): unknown => {
      try {
        return run();
      } catch (error) {
        return error;
      }
    };
    const database = new DatabaseSync(':memory:');
    database.exec('CREATE TABLE folders (uid_next INTEGER NOT NULL) STRICT');
    const insertion = database.prepare('INSERT INTO folders (uid_next) VALUES (:uidNext)');
    const internalErrors = [
      captureError(() => insertion.run({ uidNext: undefined as unknown as number })),
      captureError(() => insertion.run({ uidNext: null })),
      captureError(() => JSON.parse('{')),
      captureError(() => (undefined as unknown as string).length),
    ];
    database.close();
    internalErrors.push(captureError(() => database.prepare('SELECT 1')));
    for (const internalError of internalErrors) {
      assert.ok(internalError instanceof Error);
      const failure = mapMailError(internalError);
      assert.deepEqual([failure.code, failure.detail], ['INTERNAL_ERROR', internalError.message]);
      assert.equal(failure.toLogFields().err, internalError, '日志里要有原始错误');
    }

    // fetch 连不上服务器时抛出的同样是 TypeError
    const networkFailure = mapMailError(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') }));
    assert.notEqual(networkFailure.code, 'INTERNAL_ERROR');
    assert.equal(networkFailure.toLogFields().err, undefined);
  });

  it('收信正常而发信端口连不上时指出端口被拦截；域名有误或密码不对时维持原来的说法', () => {
    const explain = (error: Record<string, unknown>): ErrorCode => explainBlockedSmtp(mapMailError(error)).code;
    assert.equal(explain({ code: 'ECONNRESET', message: 'Client network socket disconnected before secure TLS connection was established' }), 'MAIL_SMTP_BLOCKED');
    assert.equal(explain({ code: 'ETIMEDOUT' }), 'MAIL_SMTP_BLOCKED');
    assert.equal(explain({ code: 'ENOTFOUND' }), 'MAIL_NETWORK_UNREACHABLE');
    assert.equal(explain({ code: 'EAUTH', response: '535 authentication failed' }), 'MAIL_AUTH_FAILED');
    // 网络恢复或换了代理节点之后，排队的邮件仍应自动寄出
    assert.ok(isConnectivityFailure(explainBlockedSmtp(mapMailError({ code: 'ECONNRESET' }))));
  });
});

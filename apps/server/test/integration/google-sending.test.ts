import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buffer as readBuffer } from 'node:stream/consumers';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type {
  AccountDto,
  DraftDto,
  GoogleApplication,
  OAuthStartDto,
  ServerEvent,
  UpdateDraftBody,
  WebSendAuthorizationDto,
} from '@volant/shared/contracts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const APPLICATION: GoogleApplication = {
  clientId: '102030405060-sandbox.apps.googleusercontent.com',
  clientSecret: 'sandbox-client-secret',
};
const SENDER = { email: 'lin.zhou@gmail.test', password: 'abcdefghijklmnop', displayName: '林舟', savesSentCopy: true };
const RECIPIENT = { email: 'zhou@sandbox.test', password: 'sandbox-code', displayName: '周牧' };
const HIDDEN_RECIPIENT = { email: 'chen@sandbox.test', password: 'sandbox-code', displayName: '陈默' };
/** 比提前续期的窗口还短，因此每次发信都会先续期 */
const SHORT_TOKEN_LIFETIME_SECONDS = 120;
/** 与 Google 的真实答复结构一致 */
const API_DISABLED_REPLY = {
  error: {
    code: 403,
    message: 'Gmail API has not been used in project 102030405060 before or it is disabled.',
    errors: [{ domain: 'usageLimits', reason: 'accessNotConfigured' }],
    status: 'PERMISSION_DENIED',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'SERVICE_DISABLED', domain: 'googleapis.com' }],
  },
};

type OAuthCompletedEvent = Extract<ServerEvent, { type: 'oauth.completed' }>;

/** 立在沙盒前面的 Gmail 接口：能模拟“还没有启用接口”，并留下每次请求供核对 */
class GmailGateway {
  isApiEnabled = true;
  readonly deliveries: string[] = [];
  readonly #server: Server;

  constructor(getSandboxOrigin: () => string) {
    this.#server = createServer(async (request, response) => {
      const body = await readBuffer(request);
      if (!this.isApiEnabled) {
        response.writeHead(403, { 'Content-Type': 'application/json' }).end(JSON.stringify(API_DISABLED_REPLY));
        return;
      }
      const reply = await fetch(`${getSandboxOrigin()}${request.url}`, {
        method: request.method ?? 'POST',
        headers: { Authorization: request.headers.authorization ?? '', 'Content-Type': request.headers['content-type'] ?? '' },
        body,
      });
      if (reply.ok) {
        this.deliveries.push(body.toString('utf8'));
      }
      response.writeHead(reply.status, { 'Content-Type': 'application/json' }).end(await reply.text());
    });
  }

  async start(): Promise<void> {
    this.#server.listen(0, '127.0.0.1');
    await once(this.#server, 'listening');
  }

  get sendUrl(): string {
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}/upload/gmail/v1/users/me/messages/send?uploadType=media`;
  }

  reset(): void {
    this.isApiEnabled = true;
    this.deliveries.length = 0;
  }

  async stop(): Promise<void> {
    this.#server.closeAllConnections();
    this.#server.close();
    await once(this.#server, 'close');
  }
}

describe('Gmail · 发信端口被网络拦截时改用 HTTPS 接口', () => {
  let sandbox: MailSandbox;
  let gateway: GmailGateway;
  let app: TestApplication;

  before(async () => {
    sandbox = await startMailSandbox({
      users: [SENDER, RECIPIENT, HIDDEN_RECIPIENT],
      googleApplication: APPLICATION,
      accessTokenTtl: SHORT_TOKEN_LIFETIME_SECONDS,
    });
    gateway = new GmailGateway(() => `http://127.0.0.1:${sandbox.oauthPort}`);
    await gateway.start();
  });

  after(async () => {
    await gateway.stop();
    await sandbox.stop();
  });

  beforeEach(async () => {
    sandbox.imapServer.control.reset();
    sandbox.acceptedMessages.length = 0;
    gateway.reset();
    // 收信正常，连到发信端口后立即被断开：与只放行网页和收信的代理节点表现一致
    sandbox.smtpFault = { stage: 'connect', code: 421, message: '', shouldDisconnect: true };
    const origin = `http://127.0.0.1:${sandbox.oauthPort}`;
    app = await startTestApplication({
      configOverrides: {
        google: { authorizeUrl: `${origin}/o/oauth2/v2/auth`, tokenUrl: `${origin}/token`, gmailSendUrl: gateway.sendUrl },
      },
    });
    await app.request('/api/preferences', { method: 'PATCH', body: { undoSendSeconds: 0 } });
  });

  afterEach(async () => {
    await app.stop();
  });

  const connectGmail = (): Promise<AccountDto> => connectAccount(app, sandbox, SENDER, { providerId: 'gmail' });

  /** 代替用户在系统浏览器里完成授权：打开同意页，再跟随回跳地址 */
  async function authorize(
    accountId: string,
    { application = APPLICATION, signInAs }: { application?: GoogleApplication | null; signInAs?: string } = {},
  ): Promise<{ completed: OAuthCompletedEvent; resultPage: string; authorizationUrl: URL }> {
    const started = await app.request<OAuthStartDto>('/api/oauth/google/start', { method: 'POST', body: { accountId, application } });
    const authorizationUrl = new URL(started.authorizationUrl);
    if (signInAs) {
      authorizationUrl.searchParams.set('login_hint', signInAs);
    }
    const consent = await fetch(authorizationUrl, { redirect: 'manual' });
    const callback = await fetch(consent.headers.get('location') ?? '');
    const completed = await app.waitForEvent('oauth.completed', (event) => event.flowId === started.flowId);
    return { completed, resultPage: await callback.text(), authorizationUrl };
  }

  async function sendMail(accountId: string, changes: UpdateDraftBody = {}): Promise<DraftDto> {
    const draft = await app.request<DraftDto>('/api/drafts', { method: 'POST', body: { mode: 'new', accountId, sourceMessageId: null } });
    await app.request(`/api/drafts/${draft.id}`, {
      method: 'PATCH',
      body: { to: [{ name: '周牧', address: RECIPIENT.email }], subject: '见字如面', bodyHtml: '<p>展信佳</p>', ...changes },
    });
    return app.request<DraftDto>(`/api/drafts/${draft.id}/send`, { method: 'POST' });
  }

  const readOutgoingChannel = async (): Promise<string | undefined> => (await app.request<AccountDto[]>('/api/accounts'))[0]?.outgoingChannel;

  it('先接入收信并说明原因；授权后从接口寄出，密送名单不外泄，也不再碰 SMTP', async () => {
    const account = await connectGmail();
    const skipped = await app.waitForEvent('account.setup-progress', (event) => event.step === 'smtp' && event.state === 'skipped');
    assert.equal(skipped.failure?.code, 'MAIL_SMTP_BLOCKED');

    const { completed, resultPage, authorizationUrl } = await authorize(account.id);
    assert.equal(completed.failure, null);
    assert.match(resultPage, /Google 账户已授权/);
    assert.equal(authorizationUrl.searchParams.get('scope'), 'openid email https://www.googleapis.com/auth/gmail.send', '不应申请读取邮件的权限');
    assert.equal(await readOutgoingChannel(), 'gmail-api');

    await sendMail(account.id, { bcc: [{ name: '', address: HIDDEN_RECIPIENT.email }] });
    await app.waitForEvent('draft.sent');
    const [delivered] = sandbox.mailbox(RECIPIENT.email).listMessages('INBOX', { raw: true });
    assert.ok(delivered?.raw, '收件人应当收到邮件');
    assert.doesNotMatch(delivered.raw.toString('utf8'), /chen@sandbox\.test/);
    assert.match(gateway.deliveries[0] ?? '', /^Bcc: chen@sandbox\.test\r$/m, 'Gmail 按邮件头里的名单投递');
    assert.equal(sandbox.mailbox(HIDDEN_RECIPIENT.email).listMessages('INBOX').length, 1);
    assert.equal(sandbox.mailbox(SENDER.email).listMessages('Sent').length, 1, '由 Gmail 存档，客户端不应再存一份');
    assert.equal(gateway.deliveries.length, 1);
    assert.equal(sandbox.acceptedMessages.length, 0);
  });

  it('发信前自动续期令牌，重启之后依然有效', async () => {
    const account = await connectGmail();
    await authorize(account.id);
    await sendMail(account.id, { subject: '第一封' });
    await app.waitForEvent('draft.sent');

    const dataDir = app.dataDir;
    await app.application.shutdown();
    const origin = `http://127.0.0.1:${sandbox.oauthPort}`;
    app = await startTestApplication({
      dataDir,
      configOverrides: {
        google: { authorizeUrl: `${origin}/o/oauth2/v2/auth`, tokenUrl: `${origin}/token`, gmailSendUrl: gateway.sendUrl },
      },
    });
    await sendMail(account.id, { subject: '第二封' });
    await app.waitForEvent('draft.sent');
    assert.equal(gateway.deliveries.length, 2);
  });

  it('因端口被拦截而等待重试的邮件，在授权完成后立即寄出', async () => {
    const account = await connectGmail();
    const queued = await sendMail(account.id);
    const waiting = await app.waitForEvent('draft.updated', ({ draft }) => draft.id === queued.id && draft.failure !== null);
    assert.equal(waiting.draft.status, 'queued');
    assert.equal(waiting.draft.failure?.code, 'MAIL_SMTP_BLOCKED');

    await authorize(account.id);
    await app.waitForEvent('draft.sent', (event) => event.draftId === queued.id);
    assert.equal(gateway.deliveries.length, 1);
  });

  it('没有启用 Gmail API：授权先保留，启用后只需重新检测', async () => {
    const account = await connectGmail();
    gateway.isApiEnabled = false;
    const { completed, resultPage } = await authorize(account.id);
    assert.equal(completed.failure?.code, 'MAIL_API_DISABLED');
    assert.match(resultPage, /还差一步/);
    assert.equal(await readOutgoingChannel(), 'smtp');
    const authorization = await app.request<WebSendAuthorizationDto>(`/api/accounts/${account.id}/web-send-authorization`);
    assert.deepEqual(authorization, { isAuthorized: true, googleClientId: APPLICATION.clientId });

    const selectGmailApi = () => app.call(`/api/accounts/${account.id}/outgoing-channel`, { method: 'PUT', body: { channel: 'gmail-api' } });
    assert.equal((await selectGmailApi()).code, 'MAIL_API_DISABLED');
    gateway.isApiEnabled = true;
    assert.equal((await selectGmailApi()).code, 'OK');
    assert.equal(await readOutgoingChannel(), 'gmail-api');
    assert.equal(gateway.deliveries.length, 0, '检测不应寄出任何邮件');
  });

  it('登录了别的账户、密钥填错时拒绝，并给出原因', async () => {
    const account = await connectGmail();
    const mismatched = await authorize(account.id, { signInAs: RECIPIENT.email });
    assert.equal(mismatched.completed.failure?.code, 'OAUTH_AUTHORIZATION_FAILED');
    assert.match(mismatched.completed.failure?.message ?? '', /zhou@sandbox\.test/);

    const wrongSecret = await authorize(account.id, { application: { ...APPLICATION, clientSecret: 'wrong' } });
    assert.match(wrongSecret.completed.failure?.message ?? '', /请检查填写的应用 ID 与密钥/);
    assert.equal(await readOutgoingChannel(), 'smtp');
  });

  it('更换授权码不影响发信授权；可以改回 SMTP，再次授权时沿用已填的应用', async () => {
    const account = await connectGmail();
    await authorize(account.id);
    await app.request(`/api/accounts/${account.id}/credential`, { method: 'PUT', body: { password: SENDER.password } });
    await sendMail(account.id);
    await app.waitForEvent('draft.sent');

    await app.request(`/api/accounts/${account.id}/outgoing-channel`, { method: 'PUT', body: { channel: 'smtp' } });
    assert.equal(await readOutgoingChannel(), 'smtp');
    const { completed } = await authorize(account.id, { application: null });
    assert.equal(completed.failure, null);
    assert.equal(await readOutgoingChannel(), 'gmail-api');
  });

  it('没有登记应用、格式不对、服务商不支持时都会被拒绝', async () => {
    const account = await connectGmail();
    const start = (application: GoogleApplication | null) =>
      app.call('/api/oauth/google/start', { method: 'POST', body: { accountId: account.id, application } });
    assert.equal((await start(null)).code, 'OAUTH_CLIENT_MISSING');
    assert.equal((await start({ ...APPLICATION, clientId: 'not-a-client-id' })).code, 'VALIDATION_FAILED');

    const unsupported = await app.call(`/api/accounts/${account.id}/outgoing-channel`, { method: 'PUT', body: { channel: 'graph' } });
    assert.equal(unsupported.code, 'VALIDATION_FAILED');
    const unauthorized = await app.call(`/api/accounts/${account.id}/outgoing-channel`, { method: 'PUT', body: { channel: 'gmail-api' } });
    assert.equal(unauthorized.code, 'OAUTH_GRANT_EXPIRED');
  });
});

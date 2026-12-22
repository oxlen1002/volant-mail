import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, DraftDto, OAuthPurpose, OAuthStartDto, ServerEvent } from '@volant/shared/contracts';
import { buildAccountRequest } from '../support/api-client.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const CLIENT_ID = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
const OUTLOOK_USER = { email: 'lin@outlook.test', password: 'unused', displayName: '林舟' };
const OTHER_USER = { email: 'zhou@outlook.test', password: 'unused', displayName: '周牧' };
/** 比提前续期的窗口还短，因此每次建立连接都会先续期 */
const SHORT_TOKEN_LIFETIME_SECONDS = 120;

type OAuthCompletedEvent = Extract<ServerEvent, { type: 'oauth.completed' }>;

describe('Outlook · Microsoft 登录', () => {
  let sandbox: MailSandbox;
  let app: TestApplication;

  before(async () => {
    sandbox = await startMailSandbox({
      users: [OUTLOOK_USER, OTHER_USER],
      microsoftClientId: CLIENT_ID,
      accessTokenTtl: SHORT_TOKEN_LIFETIME_SECONDS,
    });
  });

  after(async () => {
    await sandbox.stop();
  });

  beforeEach(async () => {
    sandbox.imapServer.control.reset();
    sandbox.smtpFault = null;
    sandbox.acceptedMessages.length = 0;
    const origin = `http://127.0.0.1:${sandbox.oauthPort}`;
    app = await startTestApplication({
      configOverrides: {
        microsoft: {
          authorizeUrl: `${origin}/common/oauth2/v2.0/authorize`,
          tokenUrl: `${origin}/common/oauth2/v2.0/token`,
          graphSendMailUrl: `${origin}/v1.0/me/sendMail`,
        },
      },
    });
    await app.request('/api/preferences', { method: 'PATCH', body: { microsoftClientId: CLIENT_ID, undoSendSeconds: 0 } });
  });

  afterEach(async () => {
    await app.stop();
  });

  /** 代替用户在系统浏览器里完成登录：打开授权页，再跟随回跳地址 */
  async function authorize(options: {
    purpose?: OAuthPurpose;
    emailHint?: string;
    accountId?: string | null;
    signInAs?: string;
  }): Promise<{ completed: OAuthCompletedEvent; resultPage: string }> {
    const { purpose = 'mail', emailHint = OUTLOOK_USER.email, accountId = null, signInAs } = options;
    const { flowId, authorizationUrl } = await app.request<OAuthStartDto>('/api/oauth/microsoft/start', {
      method: 'POST',
      body: { purpose, emailHint, accountId },
    });
    const url = new URL(authorizationUrl);
    if (signInAs) {
      url.searchParams.set('login_hint', signInAs);
    }
    const consent = await fetch(url, { redirect: 'manual' });
    const callback = await fetch(consent.headers.get('location') ?? '');
    const completed = await app.waitForEvent('oauth.completed', (event) => event.flowId === flowId);
    return { completed, resultPage: await callback.text() };
  }

  async function connectOutlook(): Promise<AccountDto> {
    const { completed } = await authorize({});
    assert.equal(completed.failure, null);
    assert.equal(completed.email, OUTLOOK_USER.email);
    return connectAccount(app, sandbox, OUTLOOK_USER, {
      providerId: 'outlook',
      credential: { kind: 'oauth2', grantId: completed.grantId ?? '' },
    });
  }

  it('完成授权后以 XOAUTH2 收信，断线重连时自动续期令牌', async () => {
    const account = await connectOutlook();
    assert.equal(account.authMethod, 'oauth2');
    const since = app.events.length;
    await app.container.coordinator.restart(account.id);
    await app.waitForEvent('account.updated', (event) => event.account.status === 'online', { since });
  });

  it('微软关闭 SMTP 发信时先接入收信，追加授权后改由 Graph 发信', async () => {
    sandbox.smtpFault = {
      stage: 'auth',
      code: 535,
      message: '5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled for the Mailbox.',
    };
    const account = await connectOutlook();
    const skipped = await app.waitForEvent('account.setup-progress', (event) => event.step === 'smtp' && event.state === 'skipped');
    assert.equal(skipped.failure?.code, 'MAIL_SMTP_AUTH_DISABLED');

    const { completed } = await authorize({ purpose: 'graph-send', accountId: account.id });
    assert.equal(completed.failure, null);
    const [updatedAccount] = await app.request<AccountDto[]>('/api/accounts');
    assert.equal(updatedAccount?.outgoingChannel, 'graph');

    const draft = await app.request<DraftDto>('/api/drafts', {
      method: 'POST',
      body: { mode: 'new', accountId: account.id, sourceMessageId: null, to: [{ name: '', address: OTHER_USER.email }] },
    });
    await app.request(`/api/drafts/${draft.id}`, { method: 'PATCH', body: { subject: 'graph', bodyHtml: '<p>经 Graph 寄出</p>' } });
    await app.request(`/api/drafts/${draft.id}/send`, { method: 'POST' });
    await app.waitForEvent('draft.sent');
    assert.equal(sandbox.acceptedMessages.length, 0, '不应再走 SMTP');
    assert.equal(sandbox.mailbox(OTHER_USER.email).listMessages('INBOX').length, 1);
  });

  it('登录了另一个微软账户时拒绝绑定', async () => {
    const account = await connectOutlook();
    const { completed, resultPage } = await authorize({ accountId: account.id, signInAs: OTHER_USER.email });
    assert.equal(completed.failure?.code, 'OAUTH_AUTHORIZATION_FAILED');
    assert.match(completed.failure?.message ?? '', /zhou@outlook\.test/);
    assert.match(resultPage, /zhou@outlook\.test/);
  });

  it('没有配置应用 ID、回跳被重放、用密码接入都会被拒绝', async () => {
    const { authorizationUrl } = await app.request<OAuthStartDto>('/api/oauth/microsoft/start', {
      method: 'POST',
      body: { purpose: 'mail', emailHint: OUTLOOK_USER.email, accountId: null },
    });
    const consent = await fetch(authorizationUrl, { redirect: 'manual' });
    const callbackUrl = consent.headers.get('location') ?? '';
    await fetch(callbackUrl);
    const replayed = await fetch(callbackUrl);
    assert.match(await replayed.text(), /授权已过期/);

    const withPassword = await app.call('/api/accounts', {
      method: 'POST',
      body: buildAccountRequest(sandbox, OUTLOOK_USER, { providerId: 'outlook' }),
    });
    assert.equal(withPassword.code, 'OAUTH_AUTHORIZATION_FAILED');

    await app.request('/api/preferences', { method: 'PATCH', body: { microsoftClientId: '' } });
    const withoutClient = await app.call('/api/oauth/microsoft/start', {
      method: 'POST',
      body: { purpose: 'mail', emailHint: OUTLOOK_USER.email, accountId: null },
    });
    assert.equal(withoutClient.code, 'OAUTH_CLIENT_MISSING');
  });
});

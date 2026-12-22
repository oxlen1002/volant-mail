import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ErrorCode } from '@volant/shared/errors';
import { describeDeliveryDelay, findAccountRemedy } from './delivery-failure.ts';

const createFailure = (code: ErrorCode) => ({ code, message: '', detail: null });

describe('寄送失败的处理办法', () => {
  it('发信端口被拦截时，只有提供 HTTPS 接口的邮箱才引导去更换发信方式', () => {
    assert.equal(findAccountRemedy(createFailure('MAIL_SMTP_BLOCKED'), { providerId: 'gmail', outgoingChannel: 'smtp' }), 'outgoing');
    assert.equal(findAccountRemedy(createFailure('MAIL_SMTP_AUTH_DISABLED'), { providerId: 'outlook', outgoingChannel: 'smtp' }), 'outgoing');
    assert.equal(findAccountRemedy(createFailure('MAIL_SMTP_BLOCKED'), { providerId: 'icloud', outgoingChannel: 'smtp' }), null);
  });

  it('授权过期时，按正在使用的发信方式区分是登录授权还是发信授权', () => {
    assert.equal(findAccountRemedy(createFailure('OAUTH_GRANT_EXPIRED'), { providerId: 'outlook', outgoingChannel: 'smtp' }), 'credential');
    assert.equal(findAccountRemedy(createFailure('OAUTH_GRANT_EXPIRED'), { providerId: 'gmail', outgoingChannel: 'gmail-api' }), 'outgoing');
  });

  it('授权码失效去更新凭据；收件人有误、账户已移除时不引导', () => {
    assert.equal(findAccountRemedy(createFailure('MAIL_AUTH_FAILED'), { providerId: 'qq', outgoingChannel: 'smtp' }), 'credential');
    assert.equal(findAccountRemedy(createFailure('MAIL_RECIPIENT_REJECTED'), { providerId: 'gmail', outgoingChannel: 'smtp' }), null);
    assert.equal(findAccountRemedy(createFailure('MAIL_AUTH_FAILED'), undefined), null);
  });

  it('自动重试期间说明真正的原因', () => {
    assert.match(describeDeliveryDelay(createFailure('MAIL_SMTP_BLOCKED')), /端口被当前网络拦截/);
    assert.match(describeDeliveryDelay(createFailure('MAIL_RATE_LIMITED')), /频率/);
    assert.match(describeDeliveryDelay(createFailure('MAIL_NETWORK_UNREACHABLE')), /网络恢复/);
  });
});

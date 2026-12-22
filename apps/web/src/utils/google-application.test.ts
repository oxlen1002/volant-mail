import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getGmailApiPageUrl, isGoogleClientId, parseGoogleClientFile } from './google-application.ts';

const CLIENT_ID = '102030405060-a1b2c3.apps.googleusercontent.com';

describe('Google 客户端文件', () => {
  it('读出桌面应用的 ID 与密钥', () => {
    const content = JSON.stringify({ installed: { client_id: CLIENT_ID, project_id: 'personal-mode-app', client_secret: 'sandbox-secret', redirect_uris: ['http://localhost'] } });
    assert.deepEqual(parseGoogleClientFile(content), { application: { clientId: CLIENT_ID, clientSecret: 'sandbox-secret' } });
  });

  it('选成网页应用时说明该怎么改', () => {
    const result = parseGoogleClientFile(JSON.stringify({ web: { client_id: CLIENT_ID, client_secret: 'sandbox-secret' } }));
    assert.match('problem' in result ? result.problem : '', /桌面应用/);
  });

  it('其他文件一律拒绝，不会抛出异常', () => {
    for (const content of ['', 'not json', 'null', '[]', '{}', '{"installed":{"client_id":"abc","client_secret":"x"}}', '{"type":"service_account"}']) {
      assert.ok('problem' in parseGoogleClientFile(content), content);
    }
  });
});

describe('Google 客户端 ID', () => {
  it('只接受完整的 ID', () => {
    assert.ok(isGoogleClientId(CLIENT_ID));
    assert.ok(!isGoogleClientId('102030405060-a1b2c3'));
    assert.ok(!isGoogleClientId(`${CLIENT_ID} `));
  });

  it('启用接口的页面直接定位到对应的项目；还没填 ID 时打开通用页面', () => {
    assert.equal(getGmailApiPageUrl(CLIENT_ID), 'https://console.cloud.google.com/apis/library/gmail.googleapis.com?project=102030405060');
    assert.equal(getGmailApiPageUrl(''), 'https://console.cloud.google.com/apis/library/gmail.googleapis.com');
  });
});

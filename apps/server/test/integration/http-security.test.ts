import assert from 'node:assert/strict';
import { request as sendHttpRequest } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { startTestApplication, type TestApplication } from '../support/test-application.ts';

describe('HTTP 安全', () => {
  let app: TestApplication;

  before(async () => {
    app = await startTestApplication();
  });

  after(async () => {
    await app.stop();
  });

  /** fetch 不允许改写 Host，这里直接使用底层客户端 */
  function requestWithHost(host: string, path = '/api/health'): Promise<number> {
    const { hostname, port } = new URL(app.baseUrl);
    return new Promise((resolve, reject) => {
      sendHttpRequest({ hostname, port, path, headers: { Host: host } }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      })
        .once('error', reject)
        .end();
    });
  }

  it('没有会话 Cookie 时不能访问任何数据接口', async () => {
    for (const url of ['/api/accounts', '/api/messages?scope=inbox', '/api/events', '/api/system/info', '/api/preferences']) {
      const response = await app.fetchRaw(url, { headers: { Cookie: '' } });
      assert.equal(response.status, 401, url);
      assert.equal(((await response.json()) as { code: string }).code, 'SESSION_REQUIRED');
    }
  });

  it('启动令牌错误时换不到会话，正确时 Cookie 带有 HttpOnly 与 SameSite=Strict', async () => {
    const rejected = await fetch(`${app.baseUrl}/launch?token=guess`, { redirect: 'manual' });
    assert.equal(rejected.status, 401);
    assert.equal(rejected.headers.get('set-cookie'), null);

    const accepted = await fetch(app.application.launchUrl, { redirect: 'manual' });
    assert.equal(accepted.status, 302);
    assert.match(accepted.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Strict/);
  });

  it('同一浏览器里打开另一个实例，不会顶掉已有的会话', async () => {
    const otherApp = await startTestApplication();
    try {
      // 浏览器不按端口区分 Cookie，两个实例会同时收到双方的
      const headers = { Cookie: `${app.sessionCookie}; ${otherApp.sessionCookie}` };
      assert.equal((await app.fetchRaw('/api/accounts', { headers })).status, 200);
      assert.equal((await otherApp.fetchRaw('/api/accounts', { headers })).status, 200);
      assert.equal((await app.fetchRaw('/api/accounts', { headers: { Cookie: otherApp.sessionCookie } })).status, 401);
    } finally {
      await otherApp.stop();
    }
  });

  it('抵御 DNS 重绑定：Host 必须是本机地址与正确端口', async () => {
    const { port } = new URL(app.baseUrl);
    assert.equal(await requestWithHost(`127.0.0.1:${port}`), 200);
    assert.equal(await requestWithHost(`localhost:${port}`), 200);
    assert.equal(await requestWithHost(`attacker.example:${port}`), 403);
    assert.equal(await requestWithHost('127.0.0.1:1'), 403);
    assert.equal(await requestWithHost(`127.0.0.1.attacker.example:${port}`), 403);
  });

  it('抵御跨站请求：其他网站发起的请求即使带有 Cookie 也会被拒绝', async () => {
    for (const origin of ['https://attacker.example', 'null', 'http://localhost:1']) {
      const response = await app.fetchRaw('/api/preferences', { method: 'PATCH', body: { theme: 'dark' }, headers: { Origin: origin } });
      assert.equal(response.status, 403, origin);
    }
    const sameOrigin = await app.fetchRaw('/api/preferences', {
      method: 'PATCH',
      body: { theme: 'dark' },
      headers: { Origin: app.baseUrl },
    });
    assert.equal(sameOrigin.status, 200);
  });

  it('参数校验失败返回统一错误码与字段说明', async () => {
    const invalidRequests = [
      { url: '/api/messages?scope=everything' },
      { url: '/api/messages?scope=inbox&limit=5000' },
      { url: '/api/messages?scope=inbox&cursor=1%20OR%201=1' },
      { url: '/api/messages/flags', method: 'POST', body: { messageIds: [] } },
      { url: '/api/preferences', method: 'PATCH', body: { theme: 'neon' } },
      { url: '/api/preferences', method: 'PATCH', body: { proxyUrl: 'file:///etc/passwd' } },
      { url: '/api/system/open-external', method: 'POST', body: { url: 'file:///C:/Windows/System32/calc.exe' } },
      { url: '/api/system/open-external', method: 'POST', body: { url: 'javascript:alert(1)' } },
    ];
    for (const { url, ...options } of invalidRequests) {
      const response = await app.call(url, options);
      assert.equal(response.code, 'VALIDATION_FAILED', `${url} ${JSON.stringify(options)}`);
    }
  });

  it('不存在的资源返回对应错误码，不暴露内部细节', async () => {
    const expectations = [
      ['/api/messages/999', 'MESSAGE_NOT_FOUND'],
      ['/api/messages?scope=folder&folderId=999', 'FOLDER_NOT_FOUND'],
      ['/api/drafts/missing', 'DRAFT_NOT_FOUND'],
      ['/api/nowhere', 'RESOURCE_NOT_FOUND'],
    ] as const;
    for (const [url, code] of expectations) {
      const response = await app.call(url);
      assert.equal(response.code, code, url);
      assert.doesNotMatch(JSON.stringify(response), /\.ts|node_modules|SELECT /);
    }
  });

  it('搜索词按参数绑定处理，不会被当成 SQL 或 FTS 语法执行', async () => {
    for (const keyword of [`' OR 1=1 --`, `"unterminated`, 'NEAR(a b)', '*', 'from:%', `a" AND subject:"b`]) {
      const response = await app.call(`/api/messages?scope=all-mail&search=${encodeURIComponent(keyword)}`);
      assert.equal(response.code, 'OK', keyword);
    }
  });
});

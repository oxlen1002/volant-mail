import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import { APP_VERSION } from '../../src/config/app-config.ts';
import { isEarlierInstance, isEarlierVersion } from '../../src/desktop/running-instance.ts';

describe('比较版本', () => {
  it('逐段按数字比较，而不是按文字', () => {
    assert.equal(isEarlierVersion('1.9.0', '1.10.0'), true);
    assert.equal(isEarlierVersion('1.10.0', '1.9.0'), false);
    assert.equal(isEarlierVersion('1.10.0', '1.10.0'), false);
  });
});

describe('正在运行的实例是否来自更早的版本', () => {
  let server: Server | null = null;

  afterEach(() => {
    server?.close();
    server = null;
  });

  async function askInstance(health: unknown, statusCode = 200): Promise<boolean> {
    const requestedPaths: Array<string | undefined> = [];
    server = createServer((request, response) => {
      requestedPaths.push(request.url);
      response.writeHead(statusCode, { 'Content-Type': 'application/json' }).end(JSON.stringify(health));
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const isEarlier = await isEarlierInstance(`http://127.0.0.1:${(server.address() as AddressInfo).port}/launch?token=secret`);
    assert.deepEqual(requestedPaths, ['/api/health'], '启动令牌不应出现在请求里');
    return isEarlier;
  }

  it('1.0.0 的健康检查没有版本号，由新版接手', async () => {
    assert.equal(await askInstance({ code: 'OK', data: { application: 'volant-mail' } }), true);
  });

  it('报告的版本号更早时，由新版接手', async () => {
    assert.equal(await askInstance({ code: 'OK', data: { version: '1.0.9' } }), true);
  });

  it('版本相同或更新时沿用已有的实例', async () => {
    assert.equal(await askInstance({ code: 'OK', data: { version: APP_VERSION } }), false);
    server?.close();
    assert.equal(await askInstance({ code: 'OK', data: { version: '999.0.0' } }), false);
  });

  it('问不到结果时不请它退出', async () => {
    assert.equal(await askInstance({ code: 'REQUEST_FORBIDDEN', data: null }, 403), false);
    server?.close();
    assert.equal(await isEarlierInstance('http://127.0.0.1:1/launch?token=secret'), false);
  });
});

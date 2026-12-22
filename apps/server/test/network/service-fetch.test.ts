import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createServiceFetch } from '../../src/network/service-fetch.ts';

/** 被访问的服务：原样返回收到的内容 */
let service: Server;
/** 最简单的 HTTP CONNECT 代理，记录经过它的目标 */
let proxy: Server;
const tunnelTargets: string[] = [];

const getPort = (server: Server): number => (server.address() as AddressInfo).port;

before(async () => {
  service = createServer(async (request, response) => {
    if (request.url === '/moved') {
      response.writeHead(302, { Location: 'http://127.0.0.1:9/elsewhere' }).end();
      return;
    }
    if (request.url === '/endless') {
      response.writeHead(200).write('开始');
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }
    response.writeHead(201, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ method: request.method, authorization: request.headers.authorization, body: Buffer.concat(chunks).toString('utf8') }),
    );
  }).listen(0, '127.0.0.1');
  proxy = createServer().on('connect', (request, clientSocket: Socket) => {
    tunnelTargets.push(request.url ?? '');
    const [host = '', port] = (request.url ?? '').split(':');
    const serviceSocket = connect(Number(port), host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      serviceSocket.pipe(clientSocket).pipe(serviceSocket);
    });
    serviceSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => serviceSocket.destroy());
  }).listen(0, '127.0.0.1');
  await Promise.all([once(service, 'listening'), once(proxy, 'listening')]);
});

after(() => {
  for (const server of [service, proxy]) {
    server.closeAllConnections();
    server.close();
  }
});

for (const isProxied of [false, true]) {
  describe(isProxied ? '经代理访问外部服务' : '直接访问外部服务', () => {
    const openFetch = () => createServiceFetch({ proxyUrl: isProxied ? `http://127.0.0.1:${getPort(proxy)}` : null, connectTimeoutMs: 5_000 });
    const getUrl = (path: string): string => `http://127.0.0.1:${getPort(service)}${path}`;

    it('完整传递请求与响应', async () => {
      tunnelTargets.length = 0;
      const response = await openFetch()(getUrl('/echo'), { method: 'POST', headers: { authorization: 'Bearer sandbox' }, body: '你好' });
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { method: 'POST', authorization: 'Bearer sandbox', body: '你好' });
      assert.deepEqual(tunnelTargets, isProxied ? [`127.0.0.1:${getPort(service)}`] : []);
    });

    it('拒绝跳转，密钥不会被带到别处', async () => {
      await assert.rejects(openFetch()(getUrl('/moved'), { headers: { authorization: 'Bearer sandbox' } }), TypeError);
    });

    it('读取途中可以中止', async () => {
      const controller = new AbortController();
      const response = await openFetch()(getUrl('/endless'), { signal: controller.signal });
      const reader = response.body?.getReader();
      await reader?.read();
      setTimeout(() => controller.abort(), 20);
      await assert.rejects(reader?.read() ?? Promise.resolve());
    });
  });
}

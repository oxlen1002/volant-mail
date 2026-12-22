import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect, createServer as createTcpServer, type Socket } from 'node:net';
import { afterEach, describe, it } from 'node:test';
import type { ErrorCode } from '@volant/shared/errors';
import { postMail } from '../../src/mail/outgoing/web-delivery.ts';
import type { AppError } from '../../src/utils/app-error.ts';

const LOOPBACK_HOST = '127.0.0.1';
const MAIL = Buffer.from('Subject: hello\r\n\r\n你好\r\n');

const openServers: Array<{ close: () => void; closeAllConnections?: () => void }> = [];

async function listen<TServer extends Server | ReturnType<typeof createTcpServer>>(server: TServer): Promise<string> {
  server.listen(0, LOOPBACK_HOST);
  await once(server, 'listening');
  openServers.push(server);
  return `${LOOPBACK_HOST}:${(server.address() as AddressInfo).port}`;
}

function post(address: string, proxyAddress: string | null = null) {
  return postMail({
    sendUrl: `http://${address}/send`,
    accessToken: 'sandbox-token',
    contentType: 'message/rfc822',
    body: MAIL,
    proxyUrl: proxyAddress && `http://${proxyAddress}`,
  });
}

const failsWith = (code: ErrorCode) => (error: unknown) => (error as AppError).code === code;

describe('经 HTTPS 接口投递', () => {
  afterEach(() => {
    for (const server of openServers.splice(0)) {
      server.closeAllConnections?.();
      server.close();
    }
  });

  it('经代理原样送达，并取回接口的答复', async () => {
    const received: Array<{ authorization: string | undefined; body: string }> = [];
    const service = await listen(
      createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) {
          chunks.push(chunk as Buffer);
        }
        received.push({ authorization: request.headers.authorization, body: Buffer.concat(chunks).toString('utf8') });
        response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"id":"1"}');
      }),
    );
    const tunnelTargets: string[] = [];
    const proxy = await listen(
      createServer().on('connect', (request, clientSocket: Socket) => {
        tunnelTargets.push(request.url ?? '');
        const serviceSocket = connect(Number(service.split(':')[1]), LOOPBACK_HOST, () => {
          clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
          serviceSocket.pipe(clientSocket).pipe(serviceSocket);
        });
      }),
    );
    assert.deepEqual(await post(service, proxy), { isAccepted: true, status: 200, body: { id: '1' } });
    assert.deepEqual(received, [{ authorization: 'Bearer sandbox-token', body: MAIL.toString('utf8') }]);
    assert.deepEqual(tunnelTargets, [service]);
  });

  it('没有连上就失败：邮件必然没有寄出，可以自动重试', async () => {
    const service = createTcpServer();
    const address = await listen(service);
    service.close();
    await once(service, 'close');
    await assert.rejects(post(address), failsWith('MAIL_NETWORK_UNREACHABLE'));
  });

  it('请求发出后连接中断：可能已经寄出，不允许自动重发', async () => {
    const address = await listen(createTcpServer((socket) => socket.once('data', () => socket.destroy())));
    await assert.rejects(post(address), failsWith('DELIVERY_UNCERTAIN'));
  });

  it('答复不是 JSON 时仍能按状态码判断', async () => {
    const address = await listen(createServer((_request, response) => response.writeHead(502).end('<html>Bad Gateway</html>')));
    assert.deepEqual(await post(address), { isAccepted: false, status: 502, body: {} });
  });
});

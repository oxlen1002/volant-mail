import assert from 'node:assert/strict';
import { type AddressInfo, connect, createServer, type Server } from 'node:net';
import { after, describe, it } from 'node:test';
import fastify from 'fastify';
import { LoopbackListener } from '../../src/network/loopback-listener.ts';
import type { ApiServer } from '../../src/routes/api-server.ts';

const IPV4_LOOPBACK = '127.0.0.1';
const IPV6_LOOPBACK = '::1';

/** 占用成功时返回服务，地址或端口不可用时返回错误码 */
function occupy(host: string, port = 0): Promise<Server | string> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? ''));
    server.listen({ host, port }, () => resolve(server));
  });
}

async function readOccupation(host: string, port: number): Promise<string> {
  const outcome = await occupy(host, port);
  if (typeof outcome === 'string') {
    return outcome;
  }
  outcome.close();
  return 'free';
}

/** 有的代理软件与防火墙会拦下对 ::1 的连接，此时浏览器自动改用 127.0.0.1 */
async function canConnect(host: string): Promise<boolean> {
  const server = await occupy(host);
  if (typeof server === 'string') {
    return false;
  }
  const isConnected = await new Promise<boolean>((resolve) => {
    const socket = connect({ host, port: (server.address() as AddressInfo).port });
    socket.once('connect', () => resolve(true)).once('error', () => resolve(false));
    server.once('connection', (connection) => connection.destroy());
  });
  server.close();
  return isConnected;
}

const hasIpv6 = (await readOccupation(IPV6_LOOPBACK, 0)) === 'free';
const isIpv6Reachable = await canConnect(IPV6_LOOPBACK);

describe('在两个回环地址上监听', { skip: hasIpv6 ? false : '系统没有启用 IPv6' }, () => {
  const cleanups: Array<() => unknown> = [];

  after(async () => {
    await Promise.all(cleanups.map((cleanup) => cleanup()));
  });

  function createListener(): { app: ApiServer; listener: LoopbackListener } {
    const app = fastify() as unknown as ApiServer;
    const listener = new LoopbackListener(app);
    app.get('/', async () => 'volant');
    cleanups.push(() => app.close());
    return { app, listener };
  }

  async function assertBothOccupied(port: number, message?: string): Promise<void> {
    assert.equal(await readOccupation(IPV4_LOOPBACK, port), 'EADDRINUSE', message);
    assert.equal(await readOccupation(IPV6_LOOPBACK, port), 'EADDRINUSE', message);
  }

  it('同一个端口在两个地址上都占住，别的程序无法用另一个地址冒充', async () => {
    const port = await createListener().listener.listen(0);
    await assertBothOccupied(port);
    assert.equal(await (await fetch(`http://${IPV4_LOOPBACK}:${port}/`)).text(), 'volant');
  });

  it('从 IPv6 地址访问得到同样的回应', { skip: isIpv6Reachable ? false : '本机不允许连接 ::1' }, async () => {
    const port = await createListener().listener.listen(0);
    assert.equal(await (await fetch(`http://[${IPV6_LOOPBACK}]:${port}/`)).text(), 'volant');
  });

  it('首选端口在任何一个地址上被占用，都整体换一个端口', async () => {
    for (const host of [IPV4_LOOPBACK, IPV6_LOOPBACK]) {
      const occupant = await occupy(host);
      assert.ok(typeof occupant !== 'string');
      cleanups.push(() => occupant.close());
      const occupiedPort = (occupant.address() as AddressInfo).port;
      const port = await createListener().listener.listen(occupiedPort);
      assert.notEqual(port, occupiedPort, host);
      await assertBothOccupied(port, host);
    }
  });

  it('服务关闭后两个地址都释放', async () => {
    const { app, listener } = createListener();
    const port = await listener.listen(0);
    await app.close();
    assert.equal(await readOccupation(IPV4_LOOPBACK, port), 'free');
    assert.equal(await readOccupation(IPV6_LOOPBACK, port), 'free');
  });
});

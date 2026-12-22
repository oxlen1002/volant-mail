import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ApiServer } from '../routes/api-server.ts';

/**
 * 界面的地址用 localhost 而不是 127.0.0.1。浏览器按地址记住窗口的位置与大小，
 * 而含有点号的地址存得进去、读不回来：Chromium 会把点号当成层级分隔符。
 */
export const PAGE_HOST = 'localhost';

/** 只监听回环地址，局域网内的其他设备无法访问 */
const IPV4_LOOPBACK = '127.0.0.1';
const IPV6_LOOPBACK = '::1';
/** 系统关闭了 IPv6，localhost 只会解析到 IPv4 */
const UNSUPPORTED_ADDRESS_CODES = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);
/** 端口被其他程序占用，或被系统保留（常见于启用了 Hyper-V 的电脑） */
const UNAVAILABLE_PORT_CODES = new Set(['EADDRINUSE', 'EACCES']);
/** 由系统分配的端口也可能只在其中一个地址上空闲，因此多试几次 */
const ASSIGNED_PORT_ATTEMPTS = 5;

function hasCode(error: unknown, codes: ReadonlySet<string>): boolean {
  return codes.has((error as NodeJS.ErrnoException).code ?? '');
}

/**
 * 在 localhost 对应的两个回环地址上监听同一个端口。
 * 连接哪一个由浏览器决定，因此必须都占住：只占一个的话，另一个可能被别的程序用来冒充本服务，骗走启动令牌。
 */
export class LoopbackListener {
  readonly #app: ApiServer;
  /** 与 IPv4 共用同一套路由 */
  readonly #ipv6Server: Server;

  constructor(app: ApiServer) {
    this.#app = app;
    this.#ipv6Server = createServer((request, response) => app.routing(request, response));
    app.addHook('onClose', () => this.#closeIpv6());
  }

  /** 首选端口不可用时改由系统分配；返回实际使用的端口 */
  async listen(preferredPort: number): Promise<number> {
    await this.#app.ready();
    for (const port of [preferredPort, ...Array<number>(ASSIGNED_PORT_ATTEMPTS).fill(0)]) {
      if (await this.#tryListen(port)) {
        return (this.#app.server.address() as AddressInfo).port;
      }
    }
    throw new Error('本机没有可用的端口');
  }

  async #tryListen(port: number): Promise<boolean> {
    try {
      const ipv6Port = await this.#listenOnIpv6(port);
      await this.#app.listen({ host: IPV4_LOOPBACK, port: ipv6Port ?? port });
      return true;
    } catch (error) {
      await this.#closeIpv6();
      if (hasCode(error, UNAVAILABLE_PORT_CODES)) {
        return false;
      }
      throw error;
    }
  }

  /** 返回实际端口；系统没有启用 IPv6 时返回 null */
  #listenOnIpv6(port: number): Promise<number | null> {
    return new Promise((resolve, reject) => {
      const fail = (error: Error): void => {
        if (hasCode(error, UNSUPPORTED_ADDRESS_CODES)) {
          resolve(null);
        } else {
          reject(error);
        }
      };
      this.#ipv6Server.once('error', fail).listen({ host: IPV6_LOOPBACK, port }, () => {
        this.#ipv6Server.off('error', fail);
        resolve((this.#ipv6Server.address() as AddressInfo).port);
      });
    });
  }

  /** 事件流会一直保持连接，必须主动断开 */
  #closeIpv6(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.#ipv6Server.listening) {
        resolve();
        return;
      }
      this.#ipv6Server.close(() => resolve());
      this.#ipv6Server.closeAllConnections();
    });
  }
}

import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import type { Socket } from 'node:net';
import { SocksClient } from 'socks';

interface ProxyTarget {
  host: string;
  port: number;
}

const DEFAULT_PROXY_PORTS: Record<string, number> = { 'http:': 80, 'https:': 443 };
const DEFAULT_SOCKS_PORT = 1080;

function createProxyError(message: string): Error {
  return Object.assign(new Error(message), { code: 'EPROXY' });
}

async function openSocksSocket(proxy: URL, target: ProxyTarget, timeoutMs: number): Promise<Socket> {
  try {
    const { socket } = await SocksClient.createConnection({
      command: 'connect',
      destination: target,
      timeout: timeoutMs,
      proxy: {
        host: proxy.hostname,
        port: Number(proxy.port) || DEFAULT_SOCKS_PORT,
        type: proxy.protocol.startsWith('socks4') ? 4 : 5,
        ...(proxy.username ? { userId: decodeURIComponent(proxy.username), password: decodeURIComponent(proxy.password) } : {}),
      },
    });
    return socket;
  } catch (error) {
    // 库抛出的错误没有错误码，上层无法识别这是网络不通
    throw createProxyError(`代理没有连上目标服务器（${error instanceof Error ? error.message : String(error)}）`);
  }
}

function openHttpTunnel(proxy: URL, target: ProxyTarget, timeoutMs: number): Promise<Socket> {
  const authority = `${target.host}:${target.port}`;
  const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
  const sendRequest = proxy.protocol === 'https:' ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    const connectRequest = sendRequest({
      method: 'CONNECT',
      host: proxy.hostname,
      port: Number(proxy.port) || DEFAULT_PROXY_PORTS[proxy.protocol],
      path: authority,
      timeout: timeoutMs,
      headers: {
        Host: authority,
        ...(proxy.username ? { 'Proxy-Authorization': `Basic ${Buffer.from(credentials).toString('base64')}` } : {}),
      },
    });
    connectRequest.once('connect', (response, socket) => {
      if (response.statusCode === 200) {
        socket.setTimeout(0);
        resolve(socket);
      } else {
        socket.destroy();
        reject(createProxyError(`代理拒绝了连接（HTTP ${response.statusCode}）`));
      }
    });
    connectRequest.once('timeout', () => connectRequest.destroy(createProxyError('代理响应超时')));
    connectRequest.once('error', reject);
    connectRequest.end();
  });
}

/** 通过用户配置的代理连到目标服务器；目标域名交给代理解析，避免本地 DNS 污染 */
export function openProxySocket(proxyUrl: string, target: ProxyTarget, timeoutMs: number): Promise<Socket> {
  const proxy = new URL(proxyUrl);
  return proxy.protocol.startsWith('socks')
    ? openSocksSocket(proxy, target, timeoutMs)
    : openHttpTunnel(proxy, target, timeoutMs);
}

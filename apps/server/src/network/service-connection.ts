import { once } from 'node:events';
import { type IncomingMessage, request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { connect as connectTcp, isIP, type Socket } from 'node:net';
import { connect as connectTls } from 'node:tls';
import { openProxySocket } from './proxy-socket.ts';

export interface ConnectionTarget {
  host: string;
  port: number;
  isEncrypted: boolean;
}

export interface ConnectionOptions {
  /** 为空表示直连 */
  proxyUrl: string | null;
  timeoutMs: number;
  signal?: AbortSignal | null;
}

export interface ServiceRequest {
  method: string;
  headers: Record<string, string>;
  body: Buffer | null;
  signal?: AbortSignal | null;
}

/** 等到连接真正可用。超时统一为 ETIMEDOUT，上层据此给出提示 */
async function waitUntilReady(connection: Socket, readyEvent: 'connect' | 'secureConnect', options: ConnectionOptions): Promise<void> {
  const timeout = AbortSignal.timeout(options.timeoutMs);
  try {
    await once(connection, readyEvent, { signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout });
  } catch (error) {
    connection.destroy();
    options.signal?.throwIfAborted();
    throw timeout.aborted ? Object.assign(new Error('连接超时'), { code: 'ETIMEDOUT' }) : error;
  }
}

/**
 * 连到指定的服务器，需要加密时等握手完成才返回。
 * 有的代理会先在本机接受连接再去转发，因此 TCP 连上并不代表对方可达，握手成功才算。
 */
export async function openConnection(target: ConnectionTarget, options: ConnectionOptions): Promise<Socket> {
  const { host, port, isEncrypted } = target;
  const { proxyUrl, timeoutMs, signal } = options;
  signal?.throwIfAborted();
  const socket = proxyUrl ? await openProxySocket(proxyUrl, { host, port }, timeoutMs) : connectTcp({ host, port });
  if (isEncrypted) {
    // 按规范，直接以 IP 地址访问时不能带服务器名称
    const connection = connectTls({ socket, ALPNProtocols: ['http/1.1'], ...(isIP(host) ? {} : { servername: host }) });
    await waitUntilReady(connection, 'secureConnect', options);
    return connection;
  }
  if (socket.connecting) {
    await waitUntilReady(socket, 'connect', options);
  }
  return socket;
}

export function toConnectionTarget(url: URL): ConnectionTarget {
  const isEncrypted = url.protocol === 'https:';
  return {
    // URL 里的 IPv6 地址带方括号，建立连接时不需要
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port) || (isEncrypted ? 443 : 80),
    isEncrypted,
  };
}

/** 在已经建立的连接上发出一次请求，得到响应头后返回；连接随响应结束而关闭 */
export function sendRequest(connection: Socket, url: URL, { method, headers, body, signal }: ServiceRequest): Promise<IncomingMessage> {
  const openRequest = url.protocol === 'https:' ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    const request = openRequest(url, {
      method,
      headers: {
        ...headers,
        // 这里不做解压，直接要求对方返回原文
        'accept-encoding': 'identity',
        ...(body ? { 'content-length': String(body.length) } : {}),
      },
      createConnection: () => connection,
      ...(signal ? { signal } : {}),
    });
    request.once('response', resolve);
    request.once('error', reject);
    request.end(body);
  });
}

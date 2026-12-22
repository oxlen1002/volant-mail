import { type IncomingMessage, request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { connect as connectTls } from 'node:tls';
import { AI_POLICY } from '../config/ai-policy.ts';
import { openProxySocket } from '../mail/proxy-socket.ts';

export type ServiceFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const BODYLESS_STATUS: ReadonlySet<number> = new Set([204, 205, 304]);

function toWebResponse(message: IncomingMessage): Response {
  const status = message.statusCode ?? 502;
  const headers = new Headers();
  for (const [name, values] of Object.entries(message.headersDistinct)) {
    for (const value of values ?? []) {
      headers.append(name, value);
    }
  }
  const body = BODYLESS_STATUS.has(status) ? null : (Readable.toWeb(message) as ReadableStream<Uint8Array>);
  return new Response(body, { status, headers });
}

async function fetchThroughProxy(proxyUrl: string, request: Request, signal: AbortSignal | null): Promise<Response> {
  const url = new URL(request.url);
  const isEncrypted = url.protocol === 'https:';
  const target = { host: url.hostname, port: Number(url.port) || (isEncrypted ? 443 : 80) };
  const body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
  const socket = await openProxySocket(proxyUrl, target, AI_POLICY.request.connectTimeoutMs);
  if (signal?.aborted) {
    socket.destroy();
    throw signal.reason;
  }
  const connection = isEncrypted ? connectTls({ socket, servername: target.host, ALPNProtocols: ['http/1.1'] }) : socket;
  const sendRequest = isEncrypted ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    const proxiedRequest = sendRequest(url, {
      method: request.method,
      headers: {
        ...Object.fromEntries(request.headers),
        // 这里不做解压，直接要求对方返回原文
        'accept-encoding': 'identity',
        ...(body ? { 'content-length': String(body.length) } : {}),
      },
      createConnection: () => connection,
      ...(signal ? { signal } : {}),
    });
    proxiedRequest.once('response', (message) => {
      const isRedirect = message.headers.location !== undefined;
      if (isRedirect) {
        message.destroy();
        reject(new TypeError('AI 服务要求跳转到其他地址，已拒绝'));
        return;
      }
      resolve(toWebResponse(message));
    });
    proxiedRequest.once('error', reject);
    proxiedRequest.end(body);
  });
}

/**
 * 访问 AI 服务专用的 fetch。
 * Node 自带的 fetch 不支持 SOCKS 代理，需要时改走与收发邮件相同的代理通道；
 * 两种方式都不跟随跳转，密钥与邮件内容只会发给用户选定的地址。
 */
export function createServiceFetch(proxyUrl: string | null): ServiceFetch {
  if (!proxyUrl) {
    return (input, init) => fetch(input, { ...init, redirect: 'error' });
  }
  return (input, init) => fetchThroughProxy(proxyUrl, new Request(input, { ...init, signal: null }), init?.signal ?? null);
}

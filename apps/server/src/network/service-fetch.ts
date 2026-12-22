import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { openConnection, sendRequest, toConnectionTarget } from './service-connection.ts';

export type ServiceFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface ServiceFetchOptions {
  /** 为空表示直连 */
  proxyUrl: string | null;
  connectTimeoutMs: number;
}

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

async function fetchThroughProxy(options: ServiceFetchOptions, request: Request, signal: AbortSignal | null): Promise<Response> {
  const url = new URL(request.url);
  const body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
  const connection = await openConnection(toConnectionTarget(url), {
    proxyUrl: options.proxyUrl,
    timeoutMs: options.connectTimeoutMs,
    signal,
  });
  const message = await sendRequest(connection, url, {
    method: request.method,
    headers: Object.fromEntries(request.headers),
    body,
    signal,
  });
  if (message.headers.location !== undefined) {
    message.destroy();
    throw new TypeError('服务要求跳转到其他地址，已拒绝');
  }
  return toWebResponse(message);
}

/**
 * 访问外部服务（AI、授权登录）专用的 fetch。
 * Node 自带的 fetch 不支持 SOCKS 代理，需要时改走与收发邮件相同的代理通道；
 * 两种方式都不跟随跳转，密钥与邮件内容只会发给用户选定的地址。
 */
export function createServiceFetch(options: ServiceFetchOptions): ServiceFetch {
  if (!options.proxyUrl) {
    return (input, init) => fetch(input, { ...init, redirect: 'error' });
  }
  return (input, init) => fetchThroughProxy(options, new Request(input, { ...init, signal: null }), init?.signal ?? null);
}

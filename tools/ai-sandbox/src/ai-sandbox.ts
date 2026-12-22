import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { ANTHROPIC_STREAM_WRITER, type FinishReason, OPENAI_STREAM_WRITER, type StreamWriter } from './stream-writers.ts';

const LOOPBACK_HOST = '127.0.0.1';
const CHUNK_LENGTH = 6;

export interface AiSandboxRequest {
  protocol: 'openai' | 'anthropic';
  model: string;
  system: string;
  prompt: string;
  /** 完整的请求体，供测试检查附加字段 */
  body: Record<string, unknown>;
  headers: IncomingMessage['headers'];
}

/** 正常回答直接返回文字；其余情况用对象描述 */
export type AiSandboxReply =
  | string
  | { text: string; finishReason: FinishReason }
  | { status: number; error: unknown }
  /** 输出一部分后断开连接 */
  | { text: string; isConnectionLost: true };

export type AiSandboxResponder = (request: AiSandboxRequest) => AiSandboxReply;

interface AiSandboxOptions {
  apiKey: string;
  models: string[];
  respond: AiSandboxResponder;
  /** 开口之前的停顿与每段文字的间隔；演示时放慢，便于看清文字逐渐写出的效果 */
  thinkingDelayMs?: number;
  chunkDelayMs?: number;
}

export class AiSandbox {
  readonly requests: AiSandboxRequest[] = [];
  readonly baseUrl: string;
  readonly #close: () => Promise<void>;
  /** 可随时替换，让同一个沙盒在不同用例里表现不同 */
  respond: AiSandboxResponder;
  /** 尚未写完就被对方断开的回答数 */
  cancelledCount = 0;

  constructor(baseUrl: string, respond: AiSandboxResponder, close: () => Promise<void>) {
    this.baseUrl = baseUrl;
    this.respond = respond;
    this.#close = close;
  }

  /** OpenAI 兼容服务习惯把版本号写在接口地址里 */
  get openAiBaseUrl(): string {
    return `${this.baseUrl}/v1`;
  }

  stop(): Promise<void> {
    return this.#close();
  }
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
}

function describeRequest(protocol: AiSandboxRequest['protocol'], body: Record<string, unknown>, headers: IncomingMessage['headers']): AiSandboxRequest {
  const messages = body.messages as Array<{ role: string; content: string }>;
  return {
    protocol,
    model: String(body.model),
    system: protocol === 'anthropic' ? String(body.system ?? '') : (messages.find(({ role }) => role === 'system')?.content ?? ''),
    prompt: messages.findLast(({ role }) => role === 'user')?.content ?? '',
    body,
    headers,
  };
}

/** 在本机模拟一个 AI 服务，不连接任何外部网络 */
export async function startAiSandbox(options: AiSandboxOptions): Promise<AiSandbox> {
  const { apiKey, models, thinkingDelayMs = 0, chunkDelayMs = 0 } = options;

  async function streamReply(response: ServerResponse, writer: StreamWriter, request: AiSandboxRequest): Promise<void> {
    const reply = sandbox.respond(request);
    if (typeof reply === 'object' && 'status' in reply) {
      sendJson(response, reply.status, reply.error);
      return;
    }
    const text = typeof reply === 'string' ? reply : reply.text;
    await delay(thinkingDelayMs);
    writer.begin(response, request.model);
    for (let start = 0; start < text.length; start += CHUNK_LENGTH) {
      if (response.destroyed) {
        sandbox.cancelledCount += 1;
        return;
      }
      writer.writeText(response, text.slice(start, start + CHUNK_LENGTH));
      await delay(chunkDelayMs);
    }
    if (typeof reply === 'object' && 'isConnectionLost' in reply) {
      response.destroy();
      return;
    }
    writer.finish(response, typeof reply === 'string' ? 'stop' : reply.finishReason);
  }

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const isAnthropic = request.headers['anthropic-version'] !== undefined;
    const suppliedKey = request.headers.authorization?.replace('Bearer ', '');
    if (suppliedKey !== apiKey) {
      const error = { type: 'authentication_error', code: 'invalid_api_key', message: `Incorrect API key provided: ${suppliedKey}` };
      sendJson(response, 401, isAnthropic ? { type: 'error', error } : { error });
      return;
    }
    const pathname = (request.url ?? '').split('?')[0];
    if (pathname === '/v1/models') {
      const list = models.map((id) => ({ id, type: 'model', object: 'model', display_name: id, created_at: '2026-01-01T00:00:00Z' }));
      sendJson(response, 200, { object: 'list', data: list, has_more: false, first_id: models[0] ?? null, last_id: models.at(-1) ?? null });
      return;
    }
    const protocol = pathname === '/v1/messages' ? 'anthropic' : pathname === '/v1/chat/completions' ? 'openai' : null;
    if (!protocol) {
      response.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>Not Found</h1>');
      return;
    }
    const sandboxRequest = describeRequest(protocol, await readJsonBody(request), request.headers);
    sandbox.requests.push(sandboxRequest);
    await streamReply(response, protocol === 'anthropic' ? ANTHROPIC_STREAM_WRITER : OPENAI_STREAM_WRITER, sandboxRequest);
  }

  const server = createServer((request, response) => {
    handleRequest(request, response).catch((error: unknown) => response.destroy(error instanceof Error ? error : undefined));
  });
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK_HOST, resolve));
  const sandbox = new AiSandbox(`http://${LOOPBACK_HOST}:${(server.address() as AddressInfo).port}`, options.respond, async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return sandbox;
}

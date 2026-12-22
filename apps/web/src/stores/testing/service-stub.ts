import type { DraftDto, MessageSummaryDto } from '@volant/shared/contracts';
import { mock } from 'node:test';

export interface ServiceRequest {
  route: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

type ServiceHandler = (request: ServiceRequest) => unknown;

/** 流式接口的响应，由测试决定何时送出哪一段 */
export class EventLineResponse {
  readonly response: Response;
  readonly #encoder = new TextEncoder();
  #controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  /** 界面停止读取后变为 true，对应真实情况下连接被断开 */
  isCancelled = false;

  constructor(events: readonly object[] = []) {
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => (this.#controller = controller),
      cancel: () => {
        this.isCancelled = true;
      },
    });
    this.response = new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } });
    events.forEach((event) => this.send(event));
  }

  send(event: object): this {
    return this.sendBytes(this.#encoder.encode(`${JSON.stringify(event)}\n`));
  }

  sendBytes(bytes: Uint8Array): this {
    this.#controller?.enqueue(bytes);
    return this;
  }

  end(): this {
    this.#controller?.close();
    return this;
  }

  fail(error: unknown): this {
    this.#controller?.error(error);
    return this;
  }
}

function toPattern(route: string): RegExp {
  return new RegExp(`^${route.replace(/:\w+/g, '[^/]+')}$`);
}

/** 代替本机服务：按“方法 路径”登记处理函数并记录收到的请求；处理函数抛错时返回失败响应 */
export class ServiceStub {
  readonly requests: ServiceRequest[] = [];
  readonly #handlers = new Map<string, ServiceHandler>();

  constructor() {
    mock.method(globalThis, 'fetch', (input: string, init: RequestInit = {}) => this.#respond(input, init));
  }

  /** 路径里的编号写成 :id；重复登记时以最后一次为准 */
  handle(route: string, handler: ServiceHandler): this {
    this.#handlers.set(route, handler);
    return this;
  }

  requestsTo(route: string): ServiceRequest[] {
    return this.requests.filter((request) => request.route === route);
  }

  async #respond(input: string, init: RequestInit): Promise<Response> {
    const url = new URL(input, 'http://127.0.0.1');
    const path = url.pathname.replace(/^\/api/, '');
    const target = `${init.method ?? 'GET'} ${path}`;
    const route = [...this.#handlers.keys()].find((candidate) => toPattern(candidate).test(target));
    if (!route) {
      throw new Error(`没有登记的请求：${target}`);
    }
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : init.body;
    const request: ServiceRequest = { route, path, query: url.searchParams, body };
    this.requests.push(request);
    try {
      const result = await this.#handlers.get(route)?.(request);
      if (result instanceof EventLineResponse) {
        // 真实的 fetch 会在中止时让正在进行的读取失败
        init.signal?.addEventListener('abort', () => result.fail(init.signal?.reason));
        return result.response;
      }
      return Response.json({ code: 'OK', data: result ?? null, requestId: 'request' });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return Response.json({ code: 'INTERNAL_ERROR', message: '服务内部出错', detail, requestId: 'request' }, { status: 500 });
    }
  }
}

/** 走完已经就绪的异步任务。定时器被接管时不能用 setTimeout 等待，因此借用 setImmediate */
export async function settle(): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

export function createSummary(changes: Partial<MessageSummaryDto> = {}): MessageSummaryDto {
  return {
    id: 1,
    accountId: 'account-1',
    folderId: 1,
    folderRole: 'inbox',
    subject: '周末去看展吗',
    from: { name: '林一', address: 'lin@example.com' },
    to: [],
    snippet: '',
    receivedAt: 0,
    sizeBytes: 0,
    isRead: false,
    isStarred: false,
    isAnswered: false,
    isForwarded: false,
    isDraft: false,
    hasAttachments: false,
    ...changes,
  };
}

export function createDraft(changes: Partial<DraftDto> = {}): DraftDto {
  return {
    id: 'draft-1',
    accountId: 'account-1',
    mode: 'new',
    sourceMessageId: null,
    to: [],
    cc: [],
    bcc: [],
    subject: '',
    bodyHtml: '',
    attachments: [],
    status: 'editing',
    sendAt: null,
    failure: null,
    updatedAt: 0,
    ...changes,
  };
}

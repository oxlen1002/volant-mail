import { PRODUCT_NAME } from '@volant/shared/brand';
import type { ApiResponse, FailureInfo } from '@volant/shared/contracts';
import { ERROR_DEFINITIONS, isErrorCode, type ErrorCode } from '@volant/shared/errors';

/** 请求没有到达本机服务时，由界面自己产生的错误 */
type ClientErrorCode = 'SERVICE_UNREACHABLE' | 'REQUEST_TIMEOUT';

const CLIENT_ERROR_MESSAGES: Record<ClientErrorCode, string> = {
  SERVICE_UNREACHABLE: `${PRODUCT_NAME} 的后台服务没有响应，可能已经退出`,
  REQUEST_TIMEOUT: '等待时间过长，请稍后重试',
};

/** 取正文、接入验证等操作需要等待远端服务器，因此上限放得较宽 */
const REQUEST_TIMEOUT_MS = 90_000;

export class ApiError extends Error {
  readonly code: ErrorCode | ClientErrorCode;
  readonly detail: string | null;

  constructor(code: ErrorCode | ClientErrorCode, message: string, detail: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.detail = detail;
  }
}

type QueryValue = string | number | boolean | null | undefined;

interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  signal?: AbortSignal | undefined;
}

/** 流式接口的失败事件会转成异常抛出，调用方只需要处理正常的事件 */
type FailureEvent = { type: 'failed'; failure: FailureInfo };
type StreamEvent = { type: string };

let handleSessionExpired: () => void = () => undefined;

/** 会话失效需要整页提示，由应用入口统一处理 */
export function onSessionExpired(handler: () => void): void {
  handleSessionExpired = handler;
}

function buildUrl(path: string, query: Record<string, QueryValue> = {}): string {
  const parameters = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      parameters.set(name, String(value));
    }
  }
  const queryString = parameters.toString();
  return `/api${path}${queryString ? `?${queryString}` : ''}`;
}

function toTransportError(error: unknown, signal: AbortSignal | undefined): unknown {
  if (signal?.aborted) {
    return error;
  }
  const code = error instanceof DOMException && error.name === 'TimeoutError' ? 'REQUEST_TIMEOUT' : 'SERVICE_UNREACHABLE';
  return new ApiError(code, CLIENT_ERROR_MESSAGES[code]);
}

async function parseResponse<TData>(response: Response): Promise<TData> {
  const payload = (await response.json().catch(() => null)) as ApiResponse<TData> | null;
  if (payload?.code === 'OK') {
    return payload.data;
  }
  if (!payload || !isErrorCode(payload.code)) {
    throw new ApiError('INTERNAL_ERROR', ERROR_DEFINITIONS.INTERNAL_ERROR.message, `HTTP ${response.status}`);
  }
  if (payload.code === 'SESSION_REQUIRED') {
    handleSessionExpired();
  }
  throw new ApiError(payload.code, payload.message, payload.detail);
}

function encodeBody(body: unknown): Pick<RequestInit, 'body' | 'headers'> {
  if (body === undefined) {
    return {};
  }
  return body instanceof FormData ? { body } : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } };
}

async function request<TData>(method: string, path: string, { query, body, signal }: RequestOptions = {}): Promise<TData> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetch(buildUrl(path, query), {
    method,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ...encodeBody(body),
  }).catch((error: unknown) => {
    throw toTransportError(error, signal);
  });
  return parseResponse<TData>(response);
}

/** 把字节流拆成一行行 JSON；一次收到的数据可能停在半行，要等到换行符才算完整 */
async function* readEventLines<TEvent>(body: ReadableStream<Uint8Array<ArrayBuffer>>, signal: AbortSignal): AsyncGenerator<TEvent> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pendingText = '';
  try {
    while (true) {
      const { value, done } = await reader.read().catch((error: unknown) => {
        throw toTransportError(error, signal);
      });
      if (done) {
        return;
      }
      const lines = (pendingText + value).split('\n');
      pendingText = lines.pop() ?? '';
      for (const line of lines) {
        yield JSON.parse(line) as TEvent;
      }
    }
  } finally {
    // 调用方中途不再读取时，同时断开连接，后端随之停止生成
    await reader.cancel().catch(() => undefined);
  }
}

/**
 * 逐个取得后端持续返回的事件，直到 completed。
 * 不设总时长上限：远端是否失去响应由后端判断，并以失败事件告知。
 */
async function* streamEvents<TEvent extends StreamEvent>(path: string, body: unknown, signal: AbortSignal): AsyncGenerator<Exclude<TEvent, FailureEvent>> {
  const response = await fetch(buildUrl(path), { method: 'POST', signal, ...encodeBody(body) }).catch((error: unknown) => {
    throw toTransportError(error, signal);
  });
  if (!response.ok || !response.body) {
    await parseResponse(response);
    return;
  }
  for await (const event of readEventLines<TEvent>(response.body, signal)) {
    if (event.type === 'failed') {
      const { code, message, detail } = (event as unknown as FailureEvent).failure;
      throw new ApiError(code, message, detail);
    }
    yield event as Exclude<TEvent, FailureEvent>;
    if (event.type === 'completed') {
      return;
    }
  }
  // 没有等到结束事件连接就断了，说明后台服务中途退出
  throw new ApiError('SERVICE_UNREACHABLE', CLIENT_ERROR_MESSAGES.SERVICE_UNREACHABLE);
}

export const httpClient = {
  get: <TData>(path: string, options?: RequestOptions) => request<TData>('GET', path, options),
  post: <TData = null>(path: string, body?: unknown, options?: RequestOptions) => request<TData>('POST', path, { ...options, body }),
  put: <TData = null>(path: string, body: unknown) => request<TData>('PUT', path, { body }),
  patch: <TData>(path: string, body: unknown) => request<TData>('PATCH', path, { body }),
  delete: <TData = null>(path: string) => request<TData>('DELETE', path),
  stream: streamEvents,
};

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** 把任意异常整理成界面可以直接展示的失败信息 */
export function describeFailure(error: unknown): { code: ApiError['code']; message: string; detail: string | null } {
  if (error instanceof ApiError) {
    return { code: error.code, message: error.message, detail: error.detail };
  }
  console.error(error);
  return {
    code: 'INTERNAL_ERROR',
    message: ERROR_DEFINITIONS.INTERNAL_ERROR.message,
    detail: error instanceof Error ? error.message : String(error),
  };
}

export type DisplayFailure = ReturnType<typeof describeFailure> | FailureInfo;

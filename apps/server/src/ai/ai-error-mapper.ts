import { getAiService, type AiServiceId } from '@volant/shared/ai';
import type { ErrorCode } from '@volant/shared/errors';
import { AppError } from '../utils/app-error.ts';

const MAX_DETAIL_LENGTH = 400;

interface ReplyRule {
  pattern: RegExp;
  code: ErrorCode;
}

/**
 * OpenAI 兼容服务的错误码没有统一标准，同一个 HTTP 状态可能是欠费、限流或审核。
 * 因此先按各家文档里的错误码与关键词识别，识别不了再按状态码归类。
 */
const REPLY_RULES: readonly ReplyRule[] = [
  {
    pattern: /insufficient.?(quota|balance|credit)|exceeded_current_quota|arrearage|overdue|balance is insufficient|余额|欠费|\b1113\b/i,
    code: 'AI_QUOTA_EXHAUSTED',
  },
  {
    pattern: /context.?(length|window)|maximum context|too many tokens|(input|prompt).{0,30}too long|range of input length|exceeds? .{0,40}tokens/i,
    code: 'AI_INPUT_TOO_LONG',
  },
  {
    pattern: /data_inspection_failed|content.?(filter|policy|management)|sensitive|risk.?control|\b1301\b/i,
    code: 'AI_CONTENT_REFUSED',
  },
  { pattern: /unsupported_country|location is not supported|region.{0,20}not (supported|allowed)/i, code: 'AI_ACCESS_DENIED' },
  {
    pattern: /invalid.{0,12}(api.?key|token)|api.?key.{0,20}(not valid|invalid|incorrect|expired)|incorrect api key/i,
    code: 'AI_KEY_REJECTED',
  },
  {
    pattern: /model.{0,80}(not.?(found|open|exist|supported)|does not exist|unavailable|deprecated|decommissioned)|(no such|unknown|invalid) model/i,
    code: 'AI_MODEL_UNAVAILABLE',
  },
];

const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  401: 'AI_KEY_REJECTED',
  402: 'AI_QUOTA_EXHAUSTED',
  403: 'AI_ACCESS_DENIED',
  404: 'AI_MODEL_UNAVAILABLE',
  408: 'AI_RESPONSE_TIMEOUT',
  413: 'AI_INPUT_TOO_LONG',
  429: 'AI_RATE_LIMITED',
  504: 'AI_RESPONSE_TIMEOUT',
};

interface ErrorReply {
  /** 错误码、类型等机器可读的部分，拼在一起供规则匹配 */
  identifiers: string;
  message: string;
}

/** 各家的错误体结构不同：有的包在 error 里，有的是数组，有的只有一句话。返回 null 表示这不是接口的错误格式 */
function readErrorReply(body: string): ErrorReply | null {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return null;
  }
  const root: unknown = Array.isArray(payload) ? payload[0] : payload;
  const error: unknown = typeof root === 'object' && root !== null && 'error' in root ? root.error : root;
  if (typeof error === 'string') {
    return { identifiers: '', message: error };
  }
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const { code, type, status, message } = error as Record<string, unknown>;
  return {
    identifiers: [code, type, status].filter((value) => value !== undefined && value !== null).join(' '),
    message: typeof message === 'string' ? message : JSON.stringify(error),
  };
}

/** 有些服务会把收到的密钥原样写进错误说明 */
export function redactSecret(text: string, secret: string | null): string {
  return secret ? text.replaceAll(secret, '***') : text;
}

function toDetail(text: string, secret: string | null): string | null {
  return redactSecret(text, secret).replace(/\s+/g, ' ').trim().slice(0, MAX_DETAIL_LENGTH) || null;
}

function classifyStatus(status: number): ErrorCode {
  return CODE_BY_STATUS[status] ?? (status >= 500 ? 'AI_SERVICE_ERROR' : 'AI_REQUEST_REJECTED');
}

export function createReplyError(reply: { status: number; body: string; apiKey: string | null }): AppError {
  const errorReply = readErrorReply(reply.body);
  if (!errorReply && reply.status < 500 && reply.status !== 401 && reply.status !== 429) {
    // 返回的是网页或空白，说明这个地址上根本不是 AI 接口
    return new AppError('AI_ENDPOINT_INVALID', {
      message: '没有在这个地址找到 AI 接口，请检查接口地址',
      detail: `HTTP ${reply.status}`,
    });
  }
  const description = `${errorReply?.identifiers ?? ''} ${errorReply?.message ?? ''}`.trim();
  const rule = REPLY_RULES.find(({ pattern }) => pattern.test(description));
  return new AppError(rule?.code ?? classifyStatus(reply.status), {
    detail: toDetail(description, reply.apiKey) ?? `HTTP ${reply.status}`,
  });
}

function readNetworkCode(error: unknown): string {
  // fetch 把真正的原因放在 cause 里
  const candidates = error instanceof Error ? [error, error.cause] : [error];
  for (const candidate of candidates) {
    if (typeof candidate === 'object' && candidate !== null && 'code' in candidate && typeof candidate.code === 'string') {
      return candidate.code;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

/** 请求没有得到回应：断网、域名解析失败、代理不通，或本机服务没有启动 */
export function createUnreachableError(serviceId: AiServiceId, error: unknown): AppError {
  const { name, region } = getAiService(serviceId);
  return new AppError('AI_SERVICE_UNREACHABLE', {
    ...(region === 'local' ? { message: `没有连上 ${name}，请确认它正在运行，并且已经打开本地接口` } : {}),
    detail: toDetail(readNetworkCode(error), null),
    cause: error,
  });
}

const TRANSIENT_CODES: ReadonlySet<ErrorCode> = new Set(['AI_RATE_LIMITED', 'AI_SERVICE_ERROR', 'AI_SERVICE_UNREACHABLE']);

/** 稍等片刻重试就可能恢复的错误 */
export function isTransientFailure(error: unknown): boolean {
  return error instanceof AppError && TRANSIENT_CODES.has(error.code);
}

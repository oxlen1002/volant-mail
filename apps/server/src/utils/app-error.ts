import type { FailureInfo } from '@volant/shared/contracts';
import { ERROR_DEFINITIONS, type ErrorCode } from '@volant/shared/errors';

interface AppErrorOptions {
  /** 覆盖默认文案，用于给出更贴合当前场景的下一步指引 */
  message?: string;
  /** 服务器原始回复，供“查看详情”展示；不得包含密码或令牌 */
  detail?: string | null;
  cause?: unknown;
}

interface FailureLogFields {
  code: ErrorCode;
  detail: string | null;
  err?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | null;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    super(options.message ?? ERROR_DEFINITIONS[code].message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.detail = options.detail ?? null;
  }

  get httpStatus(): number {
    return ERROR_DEFINITIONS[this.code].httpStatus;
  }

  toFailure(): FailureInfo {
    return { code: this.code, message: this.message, detail: this.detail };
  }

  /** 写进日志的字段。程序内部错误要附上原始错误与堆栈，“请查看日志”才有内容可看 */
  toLogFields(): FailureLogFields {
    return {
      code: this.code,
      detail: this.detail,
      ...(this.code === 'INTERNAL_ERROR' ? { err: this.cause ?? this } : {}),
    };
  }
}

import type { ErrorCode } from '../errors/error-codes.ts';

export interface ApiSuccess<TData> {
  code: 'OK';
  data: TData;
  requestId: string;
}

export interface ApiFailure {
  code: ErrorCode;
  message: string;
  /** 供“查看详情”展示的服务器原始回复或字段校验信息 */
  detail: string | null;
  requestId: string;
}

export type ApiResponse<TData> = ApiSuccess<TData> | ApiFailure;

export interface FailureInfo {
  code: ErrorCode;
  message: string;
  detail: string | null;
}

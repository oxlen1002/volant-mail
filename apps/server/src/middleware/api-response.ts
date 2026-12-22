import type { ApiSuccess } from '@volant/shared/contracts';
import type { FastifyRequest } from 'fastify';

/** 所有 JSON 接口统一的成功外壳；失败外壳由 error-handler 负责 */
export function success(request: FastifyRequest): ApiSuccess<null>;
export function success<TData>(request: FastifyRequest, data: TData): ApiSuccess<TData>;
export function success<TData>(request: FastifyRequest, data: TData | null = null): ApiSuccess<TData | null> {
  return { code: 'OK', data, requestId: request.id };
}

import type { ApiFailure } from '@volant/shared/contracts';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../utils/app-error.ts';

/** 框架自身抛出的错误，转换为项目统一的错误码 */
function toAppError(error: Partial<FastifyError>): AppError {
  if (error.validation) {
    return new AppError('VALIDATION_FAILED', { detail: error.message ?? null, cause: error });
  }
  if (error.code === 'FST_REQ_FILE_TOO_LARGE' || error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    return new AppError('ATTACHMENT_TOO_LARGE', { cause: error });
  }
  if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
    return new AppError('VALIDATION_FAILED', { detail: error.message ?? null, cause: error });
  }
  return new AppError('INTERNAL_ERROR', { cause: error });
}

/** 统一错误类型并记录日志；普通接口与流式接口都经过这里 */
export function reportFailure(error: unknown, request: FastifyRequest): AppError {
  const failure = error instanceof AppError ? error : toAppError(error instanceof Error ? error : { message: String(error) });
  if (failure.code === 'INTERNAL_ERROR') {
    request.log.error({ err: error, route: request.routeOptions.url }, '接口出现未预期的错误');
  } else {
    request.log.debug({ code: failure.code, detail: failure.detail, route: request.routeOptions.url }, '接口返回失败');
  }
  return failure;
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    const failure = reportFailure(error, request);
    const body: ApiFailure = {
      code: failure.code,
      message: failure.message,
      detail: failure.detail,
      requestId: request.id,
    };
    return reply.status(failure.httpStatus).type('application/json; charset=utf-8').send(body);
  });
}

import type { FastifyReply } from 'fastify';

/** 界面取消请求或窗口关闭时中止，后续的耗时操作可以立即停下 */
export function createClientSignal(reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  reply.raw.once('close', () => controller.abort());
  return controller.signal;
}

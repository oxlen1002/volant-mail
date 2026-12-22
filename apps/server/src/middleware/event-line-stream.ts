import type { FailureInfo } from '@volant/shared/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { EventOutlet } from '../events/event-outlet.ts';
import { createClientSignal } from './client-signal.ts';
import { reportFailure } from './error-handler.ts';

const EVENT_LINE_HEADERS = {
  'Content-Type': 'application/x-ndjson; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
} as const;

/** 流式接口共有的结束方式 */
type StreamEvent = { type: string } | { type: 'failed'; failure: FailureInfo };

/**
 * 以“每行一个 JSON”的形式持续返回结果。
 * 第一个事件产生之前的失败按普通接口处理，界面能拿到准确的状态码与错误码；
 * 之后响应头已经发出，失败只能作为最后一个事件告知。
 */
export async function streamEventLines<TEvent extends StreamEvent>(
  request: FastifyRequest,
  reply: FastifyReply,
  work: (outlet: EventOutlet<TEvent | { type: 'failed'; failure: FailureInfo }>) => Promise<void>,
): Promise<void> {
  const { raw } = reply;
  const signal = createClientSignal(reply);
  let isFinished = false;
  const emit = (event: TEvent | { type: 'failed'; failure: FailureInfo }): void => {
    if (isFinished || signal.aborted) {
      return;
    }
    if (!raw.headersSent) {
      reply.hijack();
      raw.writeHead(200, EVENT_LINE_HEADERS);
    }
    raw.write(`${JSON.stringify(event)}\n`);
  };

  try {
    await work({ emit, signal });
  } catch (error) {
    if (signal.aborted) {
      // 界面已经离开，不存在接收方，也不算故障
      reply.hijack();
      return;
    }
    if (!raw.headersSent) {
      throw error;
    }
    emit({ type: 'failed', failure: reportFailure(error, request).toFailure() });
  }
  isFinished = true;
  raw.end();
}

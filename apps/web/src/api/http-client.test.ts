import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { EventLineResponse, ServiceStub } from '../stores/testing/service-stub.ts';
import { httpClient } from './http-client.ts';

type ProgressEvent = { type: 'delta'; text: string } | { type: 'completed' };

const ROUTE = 'POST /messages/:id/summary';

async function readAll(stream: AsyncIterable<ProgressEvent>): Promise<ProgressEvent[]> {
  const events: ProgressEvent[] = [];
  for await (const event of stream) {
    events.push(event);
  }
  return events;
}

describe('逐行读取后端持续返回的事件', () => {
  let service: ServiceStub;

  beforeEach(() => {
    service = new ServiceStub();
  });
  afterEach(() => mock.restoreAll());

  function openStream(signal: AbortSignal = new AbortController().signal): AsyncGenerator<ProgressEvent> {
    return httpClient.stream<ProgressEvent>('/messages/1/summary', {}, signal);
  }

  it('数据在半行甚至半个汉字处断开时，也能拼回完整的事件', async () => {
    const reply = new EventLineResponse();
    service.handle(ROUTE, () => reply);
    const bytes = new TextEncoder().encode('{"type":"delta","text":"周五前确认"}\n{"type":"completed"}\n');
    for (const byte of bytes) {
      reply.sendBytes(Uint8Array.of(byte));
    }
    assert.deepEqual(await readAll(openStream()), [{ type: 'delta', text: '周五前确认' }, { type: 'completed' }]);
  });

  it('失败事件转成异常，保留错误码与说明', async () => {
    const failure = { code: 'AI_QUOTA_EXHAUSTED', message: '余额已用完', detail: 'insufficient balance' };
    service.handle(ROUTE, () => new EventLineResponse([{ type: 'delta', text: '写到一半' }, { type: 'failed', failure }]));
    const events: ProgressEvent[] = [];
    await assert.rejects(
      async () => {
        for await (const event of openStream()) {
          events.push(event);
        }
      },
      { name: 'ApiError', ...failure },
    );
    assert.equal(events.length, 1);
  });

  it('没有等到结束事件连接就断开，视为后台服务已经退出', async () => {
    service.handle(ROUTE, () => new EventLineResponse([{ type: 'delta', text: '写到一半' }]).end());
    await assert.rejects(readAll(openStream()), { code: 'SERVICE_UNREACHABLE' });
  });

  it('开始之前就失败时，使用普通接口的错误', async () => {
    service.handle(ROUTE, () => {
      throw new Error('database is locked');
    });
    await assert.rejects(readAll(openStream()), { code: 'INTERNAL_ERROR', detail: 'database is locked' });
  });

  it('调用方中途不再读取时断开连接', async () => {
    const reply = new EventLineResponse([{ type: 'delta', text: '第一段' }]);
    service.handle(ROUTE, () => reply);
    for await (const event of openStream()) {
      assert.equal(event.type, 'delta');
      break;
    }
    assert.equal(reply.isCancelled, true);
  });
});

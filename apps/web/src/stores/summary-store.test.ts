import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { SummarizeMessageBody } from '@volant/shared/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { useSummaryStore } from './summary-store.ts';
import { EventLineResponse, ServiceStub, settle } from './testing/service-stub.ts';

const ROUTE = 'POST /messages/:id/summary';
const MESSAGE_ID = 7;
const BODY: SummarizeMessageBody = { language: 'zh-Hans', isRefresh: false };
const STARTED = { type: 'started', serviceName: 'DeepSeek', model: 'deepseek-flash', messageCount: 3, isTruncated: false };

describe('邮件总结', () => {
  let service: ServiceStub;

  beforeEach(() => {
    service = new ServiceStub();
    setActivePinia(createPinia());
  });
  afterEach(() => mock.restoreAll());

  it('依次经过读信、书写与完成，边写边能看到内容', async () => {
    const reply = new EventLineResponse();
    service.handle(ROUTE, () => reply);
    const summaries = useSummaryStore();
    const finished = summaries.summarize(MESSAGE_ID, BODY);
    assert.equal(summaries.find(MESSAGE_ID)?.phase, 'reading');

    reply.send(STARTED).send({ type: 'delta', text: '# 周五前确认' });
    await settle();
    assert.deepEqual(
      [summaries.find(MESSAGE_ID)?.phase, summaries.find(MESSAGE_ID)?.text, summaries.find(MESSAGE_ID)?.messageCount],
      ['writing', '# 周五前确认', 3],
    );

    reply.send({ type: 'delta', text: '三处改动' }).send({ type: 'completed', createdAt: 0 });
    await finished;
    assert.deepEqual([summaries.find(MESSAGE_ID)?.phase, summaries.find(MESSAGE_ID)?.text], ['completed', '# 周五前确认三处改动']);
  });

  it('停止后保留已经写出的部分，并且不算失败', async () => {
    const reply = new EventLineResponse([STARTED, { type: 'delta', text: '# 写到一半' }]);
    service.handle(ROUTE, () => reply);
    const summaries = useSummaryStore();
    const finished = summaries.summarize(MESSAGE_ID, BODY);
    await settle();
    summaries.stop(MESSAGE_ID);
    await finished;
    assert.deepEqual(
      [summaries.find(MESSAGE_ID)?.phase, summaries.find(MESSAGE_ID)?.text, summaries.find(MESSAGE_ID)?.failure],
      ['stopped', '# 写到一半', null],
    );
  });

  it('中途失败时保留内容并说明原因', async () => {
    const failure = { code: 'AI_RESPONSE_TIMEOUT', message: 'AI 服务长时间没有回应，请重试', detail: null };
    service.handle(ROUTE, () => new EventLineResponse([STARTED, { type: 'delta', text: '# 写到一半' }, { type: 'failed', failure }]));
    const summaries = useSummaryStore();
    await summaries.summarize(MESSAGE_ID, BODY);
    assert.equal(summaries.find(MESSAGE_ID)?.phase, 'failed');
    assert.deepEqual(summaries.find(MESSAGE_ID)?.failure, failure);
  });

  it('重新生成时，被取代的那一次不会再改动内容', async () => {
    const replies = [new EventLineResponse([STARTED, { type: 'delta', text: '# 旧的' }]), new EventLineResponse([STARTED, { type: 'delta', text: '# 新的' }])];
    service.handle(ROUTE, () => replies[service.requestsTo(ROUTE).length - 1]);
    const summaries = useSummaryStore();
    const firstRun = summaries.summarize(MESSAGE_ID, BODY);
    await settle();
    const secondRun = summaries.summarize(MESSAGE_ID, { ...BODY, isRefresh: true });
    await firstRun;
    replies[1]?.send({ type: 'completed', createdAt: 0 });
    await secondRun;
    assert.deepEqual([summaries.find(MESSAGE_ID)?.phase, summaries.find(MESSAGE_ID)?.text], ['completed', '# 新的']);
    assert.equal((service.requestsTo(ROUTE)[1]?.body as SummarizeMessageBody).isRefresh, true);
  });

  it('看别的邮件时继续在后台生成', async () => {
    const reply = new EventLineResponse([STARTED]);
    service.handle(ROUTE, ({ path }) => (path.includes(`/${MESSAGE_ID}/`) ? reply : new EventLineResponse([STARTED, { type: 'completed', createdAt: 0 }])));
    const summaries = useSummaryStore();
    const firstRun = summaries.summarize(MESSAGE_ID, BODY);
    await summaries.summarize(MESSAGE_ID + 1, BODY);
    reply.send({ type: 'delta', text: '# 写好了' }).send({ type: 'completed', createdAt: 0 });
    await firstRun;
    assert.equal(summaries.find(MESSAGE_ID)?.text, '# 写好了');
  });
});

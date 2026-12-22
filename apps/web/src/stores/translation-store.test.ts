import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { TranslateMessageBody } from '@volant/shared/contracts';
import { LIMITS } from '@volant/shared/limits';
import { createPinia, setActivePinia } from 'pinia';
import { EventLineResponse, ServiceStub, type ServiceRequest, settle } from './testing/service-stub.ts';
import { listMissingSources, useTranslationStore } from './translation-store.ts';

const ROUTE = 'POST /messages/:id/translation';
const MESSAGE_ID = 7;
const COMPLETED = { type: 'completed', missingCount: 0 };

const readSegments = ({ body }: ServiceRequest): string[] => (body as TranslateMessageBody).segments;

/** 把每一段都“译”成带前缀的文字 */
function translateAll(request: ServiceRequest): EventLineResponse {
  return new EventLineResponse([...readSegments(request).map((text, index) => ({ type: 'segment', index, text: `译：${text}` })), COMPLETED]);
}

describe('邮件翻译', () => {
  let service: ServiceStub;

  beforeEach(() => {
    service = new ServiceStub().handle(ROUTE, translateAll);
    setActivePinia(createPinia());
  });
  afterEach(() => mock.restoreAll());

  function open(): ReturnType<typeof useTranslationStore> {
    const translations = useTranslationStore();
    translations.open(MESSAGE_ID, 'zh-Hans');
    return translations;
  }

  it('译文按原文对应，与返回的先后无关', async () => {
    service.handle(ROUTE, () => new EventLineResponse([{ type: 'segment', index: 1, text: '再见' }, { type: 'segment', index: 0, text: '你好' }, COMPLETED]));
    const translations = open();
    await translations.submit(MESSAGE_ID, { sources: ['Hello', 'Goodbye'], isTruncated: false });
    assert.deepEqual(Object.fromEntries(translations.find(MESSAGE_ID)?.translations ?? []), { Hello: '你好', Goodbye: '再见' });
    assert.equal(translations.find(MESSAGE_ID)?.phase, 'completed');
  });

  it('重复提交已经译过的段落不会再发请求', async () => {
    const translations = open();
    await translations.submit(MESSAGE_ID, { sources: ['Hello'], isTruncated: false });
    await translations.submit(MESSAGE_ID, { sources: ['Hello'], isTruncated: false });
    assert.equal(service.requestsTo(ROUTE).length, 1);
  });

  it('翻译途中追加的段落排在后面接着译', async () => {
    const firstReply = new EventLineResponse();
    service.handle(ROUTE, (request) => (service.requestsTo(ROUTE).length === 1 ? firstReply : translateAll(request)));
    const translations = open();
    const finished = translations.submit(MESSAGE_ID, { sources: ['Hello'], isTruncated: false });
    await settle();
    await translations.submit(MESSAGE_ID, { sources: ['Earlier message'], isTruncated: false });
    assert.equal(service.requestsTo(ROUTE).length, 1);

    firstReply.send({ type: 'segment', index: 0, text: '你好' }).send(COMPLETED);
    await finished;
    assert.deepEqual(service.requestsTo(ROUTE).map(readSegments), [['Hello'], ['Earlier message']]);
    assert.equal(translations.find(MESSAGE_ID)?.phase, 'completed');
  });

  it('停下后能从剩下的部分继续，译好的不再重复', async () => {
    const firstReply = new EventLineResponse([{ type: 'segment', index: 0, text: '你好' }]);
    service.handle(ROUTE, (request) => (service.requestsTo(ROUTE).length === 1 ? firstReply : translateAll(request)));
    const translations = open();
    const stopped = translations.submit(MESSAGE_ID, { sources: ['Hello', 'Goodbye'], isTruncated: false });
    await settle();
    translations.stop(MESSAGE_ID);
    await stopped;
    assert.equal(translations.find(MESSAGE_ID)?.phase, 'stopped');
    // 切换深浅色会让正文重新提交段落，不能因此替用户续上
    await translations.submit(MESSAGE_ID, { sources: ['Hello', 'Goodbye'], isTruncated: false });
    assert.equal(service.requestsTo(ROUTE).length, 1);

    await translations.resume(MESSAGE_ID);
    assert.deepEqual(service.requestsTo(ROUTE).map(readSegments), [['Hello', 'Goodbye'], ['Goodbye']]);
    assert.equal(translations.find(MESSAGE_ID)?.phase, 'completed');
  });

  it('离开邮件时暂停，回来后自动接着译', async () => {
    const firstReply = new EventLineResponse([{ type: 'segment', index: 0, text: '你好' }]);
    service.handle(ROUTE, (request) => (service.requestsTo(ROUTE).length === 1 ? firstReply : translateAll(request)));
    const translations = open();
    const interrupted = translations.submit(MESSAGE_ID, { sources: ['Hello', 'Goodbye'], isTruncated: false });
    await settle();
    translations.pause(MESSAGE_ID);
    // 旧的一轮还没有结束，用户就已经回来了
    const continued = translations.submit(MESSAGE_ID, { sources: ['Hello', 'Goodbye'], isTruncated: false });
    // 第一次的回答一直没有写完，能等到结束说明它确实被中止了
    await Promise.all([interrupted, continued]);
    assert.deepEqual(service.requestsTo(ROUTE).map(readSegments), [['Hello', 'Goodbye'], ['Goodbye']]);
    assert.equal(translations.find(MESSAGE_ID)?.phase, 'completed');
  });

  it('模型始终译不出的段落留作原文，不会反复重试', async () => {
    service.handle(ROUTE, () => new EventLineResponse([{ type: 'completed', missingCount: 1 }]));
    const translations = open();
    await translations.submit(MESSAGE_ID, { sources: ['???'], isTruncated: false });
    const session = translations.find(MESSAGE_ID);
    assert.ok(session);
    assert.equal(session.phase, 'completed');
    assert.deepEqual(listMissingSources(session), ['???']);
    assert.equal(service.requestsTo(ROUTE).length, 1);
  });

  it('超过单次上限时分多次提交', async () => {
    const paragraph = 'x'.repeat(LIMITS.translationSegmentLength - 10);
    const sources = Array.from({ length: 20 }, (_, index) => `${paragraph}${index}`);
    const translations = open();
    await translations.submit(MESSAGE_ID, { sources, isTruncated: false });
    const requests = service.requestsTo(ROUTE).map(readSegments);
    assert.equal(requests.flat().length, sources.length);
    assert.ok(requests.every((segments) => segments.join('').length <= LIMITS.translationTotalLength));
  });

  it('在原文与译文之间切换时，记得上次用的是哪种译文视图', () => {
    const translations = open();
    translations.setView(MESSAGE_ID, 'bilingual');
    translations.setView(MESSAGE_ID, 'original');
    translations.open(MESSAGE_ID + 1, 'zh-Hans');
    assert.equal(translations.find(MESSAGE_ID + 1)?.view, 'bilingual');
  });
});

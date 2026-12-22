import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { useReaderStore } from './reader-store.ts';
import { createSummary, ServiceStub, settle } from './testing/service-stub.ts';

const FOLLOW_CHANGES_DELAY_MS = 300;

describe('正在阅读的邮件', () => {
  let service: ServiceStub;
  let thread: MessageSummaryDto[];

  beforeEach(() => {
    thread = [createSummary()];
    service = new ServiceStub()
      .handle('GET /messages/:id/thread', () => thread)
      .handle('GET /messages/:id', ({ path }) => ({ ...createSummary({ id: Number(path.split('/').at(-1)) }), bodyHtml: '<p>周末见</p>', attachments: [] }));
    mock.timers.enable({ apis: ['setTimeout'] });
    setActivePinia(createPinia());
  });

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
  });

  async function followServer(): Promise<void> {
    mock.timers.tick(FOLLOW_CHANGES_DELAY_MS);
    await settle();
  }

  it('在其他设备上改了已读和星标后跟着更新，不重新加载正文', async () => {
    const reader = useReaderStore();
    await reader.open(createSummary());

    thread = [createSummary({ isRead: true, isStarred: true })];
    reader.scheduleFollowChanges();
    await followServer();

    assert.deepEqual([reader.summary?.isRead, reader.summary?.isStarred], [true, true]);
    assert.equal(service.requestsTo('GET /messages/:id').length, 1);
  });

  it('等待期间已经换到另一封信时，不把旧信的状态套上去', async () => {
    const reader = useReaderStore();
    await reader.open(createSummary());
    reader.scheduleFollowChanges();

    const nextMessage = createSummary({ id: 2, subject: '发票已开具' });
    thread = [createSummary({ isStarred: true }), nextMessage];
    await reader.open(nextMessage);
    await followServer();

    assert.equal(reader.messageId, 2);
    assert.equal(reader.summary?.isStarred, false);
  });

  it('来回切换看过的邮件时直接使用已有内容', async () => {
    const reader = useReaderStore();
    await reader.open(createSummary());
    await reader.open(createSummary({ id: 2 }));
    await reader.open(createSummary());

    assert.equal(reader.isLoading, false);
    assert.equal(service.requestsTo('GET /messages/:id').length, 2);
  });
});

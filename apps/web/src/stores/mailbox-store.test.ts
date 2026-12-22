import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { useMailboxStore } from './mailbox-store.ts';
import { createSummary, ServiceStub, settle } from './testing/service-stub.ts';

/** 编号越大越新，与服务端的排序一致 */
function createMessages(ids: number[]): MessageSummaryDto[] {
  return ids.map((id) => createSummary({ id, receivedAt: id }));
}

function toPage(items: MessageSummaryDto[], { nextCursor = null, hasOlderOnServer = false }: { nextCursor?: string | null; hasOlderOnServer?: boolean } = {}) {
  return { items, nextCursor, hasOlderOnServer };
}

describe('邮件列表', () => {
  let service: ServiceStub;

  beforeEach(() => {
    service = new ServiceStub().handle('POST /messages/refresh', () => null);
    setActivePinia(createPinia());
  });

  afterEach(() => mock.restoreAll());

  function listIds(): number[] {
    return useMailboxStore().messages.map(({ id }) => id);
  }

  it('切换视图后，上一个视图迟到的结果不会覆盖现在的列表', async () => {
    const inboxPage = Promise.withResolvers<ReturnType<typeof toPage>>();
    service.handle('GET /messages', ({ query }) => (query.get('scope') === 'inbox' ? inboxPage.promise : toPage(createMessages([20]))));
    const mailbox = useMailboxStore();

    const openingInbox = mailbox.openView({ scope: 'inbox' });
    await mailbox.openView({ scope: 'sent' });
    inboxPage.resolve(toPage(createMessages([10])));
    await openingInbox;

    assert.equal(mailbox.view.scope, 'sent');
    assert.deepEqual(listIds(), [20]);
  });

  it('在“未读”里读过的邮件留在原位，直到离开这个视图', async () => {
    let unreadMessages = createMessages([3, 2, 1]);
    service.handle('GET /messages', () => toPage(unreadMessages));
    const mailbox = useMailboxStore();
    await mailbox.openView({ scope: 'unread' });

    mailbox.applyFlags([2], { isRead: true });
    unreadMessages = createMessages([3, 1]);
    await mailbox.reload();
    assert.deepEqual(listIds(), [3, 2, 1]);
    assert.equal(mailbox.messageById.get(2)?.isRead, true);

    await mailbox.openView({ scope: 'starred' });
    await mailbox.openView({ scope: 'unread' });
    assert.deepEqual(listIds(), [3, 1]);
  });

  it('服务器搜索到的邮件按时间并入本地结果', async () => {
    service
      .handle('GET /messages', () => toPage(createMessages([9, 4])))
      .handle('POST /messages/remote-search', () => ({ items: createMessages([9, 6, 2]) }));
    const mailbox = useMailboxStore();
    await mailbox.setSearch('合同');
    await mailbox.searchOnServer();

    assert.deepEqual(listIds(), [9, 6, 4, 2]);
    assert.equal(mailbox.remoteSearchStatus, 'done');
  });

  it('本地翻完后才向服务器取更早的邮件；筛选视图里不自动去取', async () => {
    let cachedMessages = createMessages([5, 4]);
    service
      .handle('GET /messages', () => toPage(cachedMessages, { hasOlderOnServer: true }))
      .handle('POST /messages/load-older', () => {
        cachedMessages = createMessages([5, 4, 3]);
      });
    const mailbox = useMailboxStore();
    await mailbox.openView({ scope: 'inbox' });
    await mailbox.loadMore();
    assert.deepEqual(listIds(), [5, 4, 3]);

    await mailbox.setFilter('unread');
    await mailbox.loadMore();
    assert.equal(service.requestsTo('POST /messages/load-older').length, 1);
    await mailbox.loadMore({ isManual: true });
    assert.equal(service.requestsTo('POST /messages/load-older').length, 2);
  });

  it('移走正在看的邮件后接着看下一封，已经是最后一封时看上一封', async () => {
    service.handle('GET /messages', () => toPage(createMessages([5, 4, 3, 2])));
    const mailbox = useMailboxStore();
    await mailbox.openView({ scope: 'inbox' });

    mailbox.select(4);
    assert.equal(mailbox.findNeighborId(new Set([4, 3])), 2);
    mailbox.select(2);
    assert.equal(mailbox.findNeighborId(new Set([2])), 3);
    assert.equal(mailbox.findNeighborId(new Set([5, 4, 3, 2])), null);
  });

  it('按住 Shift 勾选一段范围；邮件被移走后不再留在勾选里', async () => {
    service.handle('GET /messages', () => toPage(createMessages([5, 4, 3, 2, 1])));
    const mailbox = useMailboxStore();
    await mailbox.openView({ scope: 'inbox' });

    mailbox.toggleChecked(4);
    mailbox.checkRange(2);
    assert.deepEqual([...mailbox.checkedIds].sort(), [2, 3, 4]);
    mailbox.removeLocally([3]);
    assert.deepEqual([...mailbox.checkedIds].sort(), [2, 4]);
  });

  it('刷新失败时保留已有列表，并说明原因', async () => {
    service
      .handle('GET /messages', () => toPage(createMessages([1])))
      .handle('POST /messages/refresh', () => {
        throw new Error('ETIMEDOUT');
      });
    const mailbox = useMailboxStore();
    await mailbox.openView({ scope: 'inbox' });
    await settle();

    assert.deepEqual(listIds(), [1]);
    assert.equal(mailbox.refreshFailure?.detail, 'ETIMEDOUT');
    assert.equal(mailbox.isRefreshing, false);
  });
});

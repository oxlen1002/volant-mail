import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { DraftDto, UpdateDraftBody } from '@volant/shared/contracts';
import { LIMITS } from '@volant/shared/limits';
import { JSDOM } from 'jsdom';
import { createPinia, setActivePinia } from 'pinia';
import { createDraft, createSummary, ServiceStub, settle } from './testing/service-stub.ts';

// 正文净化器在加载时就需要浏览器环境，因此先准备好再动态引入
const { window } = new JSDOM('');
Object.assign(globalThis, { window, document: window.document, DOMParser: window.DOMParser });
const { useComposerStore } = await import('./composer-store.ts');
const { useConfirmStore } = await import('./confirm-store.ts');
const { useToastStore } = await import('./toast-store.ts');

const AUTOSAVE_DELAY_MS = 800;

describe('写信', () => {
  let service: ServiceStub;
  let storedDraft: DraftDto;

  beforeEach(() => {
    storedDraft = createDraft();
    service = new ServiceStub()
      .handle('POST /drafts', () => storedDraft)
      .handle('PATCH /drafts/:id', ({ body }) => {
        storedDraft = { ...storedDraft, ...(body as UpdateDraftBody) };
        return storedDraft;
      })
      .handle('DELETE /drafts/:id', () => null)
      .handle('POST /drafts/:id/send', () => ({ ...storedDraft, status: 'queued', sendAt: Date.now() + 5_000 }))
      .handle('POST /drafts/:id/cancel-send', () => storedDraft);
    mock.timers.enable({ apis: ['setTimeout'] });
    setActivePinia(createPinia());
  });

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
  });

  function listSavedChanges(): unknown[] {
    return service.requestsTo('PATCH /drafts/:id').map(({ body }) => body);
  }

  it('打开后什么都没写就关闭，不留下空草稿', async () => {
    const composer = useComposerStore();
    await composer.openNew();
    assert.equal(await composer.close(), true);

    assert.equal(service.requestsTo('DELETE /drafts/:id').length, 1);
    assert.equal(composer.isOpen, false);
  });

  it('停笔片刻后自动保存，连续的改动合并成一次', async () => {
    const composer = useComposerStore();
    await composer.openNew();
    composer.registerEditor({ readHtml: () => '<p>见信好</p>' });
    composer.updateFields({ subject: '周' });
    composer.updateFields({ subject: '周末' });
    composer.markBodyChanged();
    assert.equal(composer.saveState, 'pending');

    mock.timers.tick(AUTOSAVE_DELAY_MS);
    await settle();
    assert.deepEqual(listSavedChanges(), [{ subject: '周末', bodyHtml: '<p>见信好</p>' }]);
    assert.equal(composer.saveState, 'saved');
  });

  it('上一次保存还没有返回时，后面的改动排队等候，不会先发后到', async () => {
    const firstSave = Promise.withResolvers<void>();
    service.handle('PATCH /drafts/:id', async ({ body }) => {
      await firstSave.promise;
      return { ...storedDraft, ...(body as UpdateDraftBody) };
    });
    const composer = useComposerStore();
    await composer.openNew();
    composer.updateFields({ subject: '第一稿' });
    const savingFirst = composer.save();
    composer.updateFields({ subject: '第二稿' });
    const savingSecond = composer.save();
    await settle();
    assert.deepEqual(listSavedChanges(), [{ subject: '第一稿' }]);

    firstSave.resolve();
    await Promise.all([savingFirst, savingSecond]);
    assert.deepEqual(listSavedChanges(), [{ subject: '第一稿' }, { subject: '第二稿' }]);
    assert.equal(composer.saveState, 'saved');
  });

  it('自动保存与关闭同时在等上一次保存时，关闭要等到全部存好', async () => {
    const pendingSaves: Array<PromiseWithResolvers<void>> = [];
    service.handle('PATCH /drafts/:id', async ({ body }) => {
      const pendingSave = Promise.withResolvers<void>();
      pendingSaves.push(pendingSave);
      await pendingSave.promise;
      return { ...storedDraft, ...(body as UpdateDraftBody) };
    });
    const composer = useComposerStore();
    await composer.openNew();
    composer.updateFields({ subject: '第一稿' });
    const savingFirst = composer.save();
    composer.updateFields({ subject: '第二稿' });
    const savingSecond = composer.save();
    const closing = composer.close();
    await settle();

    pendingSaves[0]?.resolve();
    await settle();
    assert.equal(composer.isOpen, true, '第二稿还没有存好，不能先关闭');
    pendingSaves[1]?.resolve();
    await Promise.all([savingFirst, savingSecond]);
    assert.equal(await closing, true);
    assert.equal(composer.isOpen, false);
  });

  it('保存失败时不关闭也不丢内容，恢复后把欠下的改动一起存上', async () => {
    service.handle('PATCH /drafts/:id', () => {
      throw new Error('磁盘已满');
    });
    const composer = useComposerStore();
    await composer.openNew();
    composer.updateFields({ subject: '季度总结' });
    assert.equal(await composer.close(), false);
    assert.equal(composer.isOpen, true);
    assert.equal(composer.saveState, 'failed');

    service.handle('PATCH /drafts/:id', ({ body }) => ({ ...storedDraft, ...(body as UpdateDraftBody) }));
    composer.updateFields({ to: [{ name: '', address: 'lin@example.com' }] });
    assert.equal(await composer.close(), true);
    assert.deepEqual(listSavedChanges().at(-1), { subject: '季度总结', to: [{ name: '', address: 'lin@example.com' }] });
  });

  it('后台断开期间写下的内容，重新连上后自动补存', async () => {
    service.handle('PATCH /drafts/:id', () => {
      throw new Error('后台没有响应');
    });
    const composer = useComposerStore();
    await composer.openNew();
    composer.updateFields({ subject: '停电时写的信' });
    mock.timers.tick(AUTOSAVE_DELAY_MS);
    await settle();
    assert.equal(composer.saveState, 'failed');

    service.handle('PATCH /drafts/:id', ({ body }) => ({ ...storedDraft, ...(body as UpdateDraftBody) }));
    composer.resumeSaving();
    await settle();
    assert.equal(composer.saveState, 'saved');
    assert.deepEqual(listSavedChanges().at(-1), { subject: '停电时写的信' });

    composer.resumeSaving();
    await settle();
    assert.equal(listSavedChanges().length, 2, '没有欠下的改动时不重复保存');
  });

  it('提到附件却没有添加时先问一句；选择返回则什么都不寄出', async () => {
    const composer = useComposerStore();
    const confirmations = useConfirmStore();
    await composer.openNew();
    composer.updateFields({ subject: '合同见附件' });
    const sending = composer.send(async () => undefined);
    await settle();
    assert.equal(confirmations.pending?.title, '忘记添加附件了吗？');

    confirmations.settle(false);
    assert.equal(await sending, false);
    assert.equal(composer.isOpen, true);
    assert.equal(service.requestsTo('POST /drafts/:id/send').length, 0);
  });

  it('寄出前先把最新正文存好，之后可以撤回继续编辑', async () => {
    const composer = useComposerStore();
    await composer.openNew();
    composer.registerEditor({ readHtml: () => '<p>周六上午十点</p>' });
    composer.updateFields({ subject: '看展' });
    assert.equal(await composer.send(async () => undefined), true);
    assert.deepEqual(listSavedChanges(), [{ subject: '看展', bodyHtml: '<p>周六上午十点</p>' }]);
    assert.equal(composer.isOpen, false);

    const undo = useToastStore().toasts.at(-1)?.action;
    assert.equal(undo?.label, '撤回');
    await undo?.run();
    assert.equal(composer.draftId, 'draft-1');
    assert.equal(composer.initialBodyHtml, '<p>周六上午十点</p>');
  });

  it('附件合计超出上限时整批不上传，并说明还剩多少空间', async () => {
    const composer = useComposerStore();
    await composer.openNew();
    const oversizedFile = new File([], '录像.mp4');
    Object.defineProperty(oversizedFile, 'size', { value: LIMITS.attachmentTotalBytes + 1 });
    await composer.attachFiles([oversizedFile]);

    assert.match(useToastStore().toasts.at(-1)?.message ?? '', /附件总大小不能超过/);
    assert.equal(service.requests.some(({ route }) => route.includes('attachments')), false);
  });

  it('快速回复把写的内容放在引用之前寄出，不打开写信窗', async () => {
    storedDraft = createDraft({ mode: 'reply', bodyHtml: '<blockquote>周末去看展吗</blockquote>' });
    const composer = useComposerStore();
    assert.equal(await composer.sendQuickReply(createSummary(), '好呀'), true);

    const [changes] = listSavedChanges() as UpdateDraftBody[];
    assert.match(changes?.bodyHtml ?? '', /好呀[\s\S]*<blockquote>/);
    assert.equal(composer.isOpen, false);
  });
});

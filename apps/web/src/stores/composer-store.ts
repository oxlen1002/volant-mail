import type { DraftAttachmentDto, DraftDto, DraftMode, MailAddress, MessageSummaryDto, UpdateDraftBody } from '@volant/shared/contracts';
import { LIMITS } from '@volant/shared/limits';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { draftApi } from '../api/draft-api.ts';
import { describeFailure } from '../api/http-client.ts';
import { formatBytes } from '../utils/byte-format.ts';
import { getDeliveryToastKey } from '../utils/delivery-failure.ts';
import { extractWrittenText, prependPlainText } from '../utils/editor-html.ts';
import { createDebouncer } from '../utils/schedule.ts';
import { useConfirmStore } from './confirm-store.ts';
import { useDraftStore } from './draft-store.ts';
import { useFolderStore } from './folder-store.ts';
import { useMailboxStore } from './mailbox-store.ts';
import { useToastStore } from './toast-store.ts';

const AUTOSAVE_DELAY_MS = 800;
/** 正文提到附件却没有添加时提醒一次 */
const ATTACHMENT_MENTION = /附件|附上|随信附|attach(?:ed|ment)/i;

export type ComposerWindowMode = 'docked' | 'expanded' | 'minimized';
export type SaveState = 'saved' | 'pending' | 'saving' | 'failed';

type DraftFields = Pick<DraftDto, 'accountId' | 'to' | 'cc' | 'bcc' | 'subject'>;

/** 一封刚刚封好的信，以及它从界面的哪个地标出发；只供寄出动画使用 */
export interface Dispatch {
  draft: DraftDto;
  origin: 'composer' | 'quick-reply';
}

export interface PendingUpload {
  id: number;
  fileName: string;
  sizeBytes: number;
}

/** 编辑器组件向状态层提供的读取接口，只有保存时才序列化正文 */
interface BodyEditor {
  readHtml: () => string;
}

function pickFields({ accountId, to, cc, bcc, subject }: DraftDto): DraftFields {
  return { accountId, to, cc, bcc, subject };
}

/** 正在写的信。同一时间只打开一封，其余保存在草稿里 */
export const useComposerStore = defineStore('composer', () => {
  const drafts = useDraftStore();
  const toasts = useToastStore();
  const confirmations = useConfirmStore();

  const draftId = ref<string | null>(null);
  const mode = ref<DraftMode>('new');
  const fields = shallowRef<DraftFields>({ accountId: '', to: [], cc: [], bcc: [], subject: '' });
  /** 仅用于初始化编辑器；之后的正文以编辑器里的为准 */
  const initialBodyHtml = ref('');
  const attachments = shallowRef<DraftAttachmentDto[]>([]);
  const pendingUploads = shallowRef<PendingUpload[]>([]);
  const windowMode = ref<ComposerWindowMode>('docked');
  const saveState = ref<SaveState>('saved');
  const isOpening = ref(false);
  const isSending = ref(false);
  const dispatch = shallowRef<Dispatch | null>(null);

  let bodyEditor: BodyEditor | null = null;
  let pendingFields: Partial<DraftFields> = {};
  let hasPendingBody = false;
  let activeSave: Promise<void> | null = null;
  /** 新建后没有改动过的草稿，关闭时直接丢弃 */
  let isPristine = false;
  let nextUploadId = 1;

  const isOpen = computed(() => draftId.value !== null);
  const visibleAttachments = computed(() => attachments.value.filter(({ isInline }) => !isInline));
  const attachmentBytes = computed(() => attachments.value.reduce((total, { sizeBytes }) => total + sizeBytes, 0));

  // ---------- 打开 ----------

  function activate(draft: DraftDto, { isNew }: { isNew: boolean }): void {
    draftId.value = draft.id;
    mode.value = draft.mode;
    fields.value = pickFields(draft);
    initialBodyHtml.value = draft.bodyHtml;
    attachments.value = draft.attachments;
    pendingUploads.value = [];
    pendingFields = {};
    hasPendingBody = false;
    saveState.value = 'saved';
    isPristine = isNew;
    if (windowMode.value === 'minimized') {
      windowMode.value = 'docked';
    }
  }

  async function openCreated(create: () => Promise<DraftDto>): Promise<void> {
    if (isOpening.value) {
      return;
    }
    isOpening.value = true;
    try {
      // 当前这封没有保存成功时留在原处，不能让新开的信把它顶掉
      if (!(await close())) {
        return;
      }
      const draft = await create();
      drafts.upsert(draft);
      activate(draft, { isNew: draft.mode !== 'edit' });
    } catch (error) {
      const { message, detail } = describeFailure(error);
      toasts.danger(message, { detail });
    } finally {
      isOpening.value = false;
    }
  }

  /** 正在看某个邮箱或它的文件夹时，新写的信默认从这个邮箱寄出；统一视图则交给服务端选默认账户 */
  function getViewedAccountId(): string | null {
    const { accountId, folderId } = useMailboxStore().view;
    return accountId ?? useFolderStore().folderById.get(folderId ?? 0)?.accountId ?? null;
  }

  function openNew({ to, accountId = getViewedAccountId() }: { to?: MailAddress[]; accountId?: string | null } = {}): Promise<void> {
    return openCreated(() => draftApi.create({ mode: 'new', accountId, sourceMessageId: null, ...(to && { to }) }));
  }

  function openFromMessage(
    message: MessageSummaryDto,
    draftMode: Exclude<DraftMode, 'new'>,
    { initialText = '' }: { initialText?: string } = {},
  ): Promise<void> {
    return openCreated(async () => {
      const draft = await draftApi.create({ mode: draftMode, accountId: message.accountId, sourceMessageId: message.id });
      return initialText.trim() ? draftApi.update(draft.id, { bodyHtml: prependPlainText(draft.bodyHtml, initialText) }) : draft;
    });
  }

  async function openDraft(draft: DraftDto): Promise<void> {
    if (draft.id === draftId.value) {
      windowMode.value = windowMode.value === 'minimized' ? 'docked' : windowMode.value;
      return;
    }
    if (draft.status === 'sending') {
      toasts.info('这封邮件正在寄出');
      return;
    }
    if (!(await close())) {
      return;
    }
    if (draft.status === 'queued') {
      await cancelSend(draft.id);
      return;
    }
    activate(draft, { isNew: false });
  }

  // ---------- 保存 ----------

  const autosaver = createDebouncer(AUTOSAVE_DELAY_MS, () => void saveQuietly());

  function registerEditor(editor: BodyEditor | null): void {
    bodyEditor = editor;
  }

  function markChanged(): void {
    isPristine = false;
    saveState.value = 'pending';
    autosaver.trigger();
  }

  function updateFields(changes: Partial<DraftFields>): void {
    fields.value = { ...fields.value, ...changes };
    pendingFields = { ...pendingFields, ...changes };
    markChanged();
  }

  function markBodyChanged(): void {
    hasPendingBody = true;
    markChanged();
  }

  async function performSave(targetId: string, changes: UpdateDraftBody): Promise<void> {
    saveState.value = 'saving';
    try {
      const draft = await draftApi.update(targetId, changes);
      drafts.upsert(draft);
      if (draftId.value === targetId && saveState.value === 'saving') {
        saveState.value = 'saved';
      }
    } catch (error) {
      if (draftId.value === targetId) {
        // 放回待保存队列，下次改动或发送时会一起重试
        pendingFields = { ...changes, ...pendingFields };
        hasPendingBody ||= changes.bodyHtml !== undefined;
        saveState.value = 'failed';
      }
      throw error;
    }
  }

  /** 同一时间只有一个保存请求，避免先发后到把旧内容覆盖回来 */
  async function save(): Promise<void> {
    autosaver.cancel();
    // 醒来时可能已有别的保存排到前面，要等到真正空闲；否则“关闭”会误以为没有改动而提前离开
    while (activeSave) {
      await activeSave.catch(() => undefined);
    }
    const targetId = draftId.value;
    const changes: UpdateDraftBody = { ...pendingFields, ...(hasPendingBody && bodyEditor && { bodyHtml: bodyEditor.readHtml() }) };
    if (targetId === null || Object.keys(changes).length === 0) {
      return;
    }
    pendingFields = {};
    hasPendingBody = false;
    const currentSave = performSave(targetId, changes);
    activeSave = currentSave;
    try {
      await currentSave;
    } finally {
      if (activeSave === currentSave) {
        activeSave = null;
      }
    }
  }

  /** 用于没有人在等结果的保存；失败由写信窗上的保存状态告知 */
  async function saveQuietly(): Promise<void> {
    await save().catch(() => undefined);
  }

  /** 与后台重新连上后，补存断线期间写下的内容 */
  function resumeSaving(): void {
    if (saveState.value === 'failed') {
      void saveQuietly();
    }
  }

  // ---------- 附件 ----------

  async function uploadFile(file: File, isInline: boolean): Promise<DraftAttachmentDto | null> {
    const targetId = draftId.value;
    if (targetId === null) {
      return null;
    }
    const upload: PendingUpload = { id: nextUploadId, fileName: file.name, sizeBytes: file.size };
    nextUploadId += 1;
    isPristine = false;
    pendingUploads.value = isInline ? pendingUploads.value : [...pendingUploads.value, upload];
    try {
      const attachment = await draftApi.uploadAttachment(targetId, file, isInline);
      if (draftId.value === targetId) {
        attachments.value = [...attachments.value, attachment];
      }
      return attachment;
    } catch (error) {
      toasts.danger(`“${file.name}”没有添加成功：${describeFailure(error).message}`);
      return null;
    } finally {
      pendingUploads.value = pendingUploads.value.filter(({ id }) => id !== upload.id);
    }
  }

  async function attachFiles(files: readonly File[]): Promise<void> {
    const remainingBytes = LIMITS.attachmentTotalBytes - attachmentBytes.value;
    const totalBytes = files.reduce((total, { size }) => total + size, 0);
    if (totalBytes > remainingBytes) {
      toasts.danger(`附件总大小不能超过 ${formatBytes(LIMITS.attachmentTotalBytes)}`, {
        detail: `还可以添加 ${formatBytes(Math.max(0, remainingBytes))}，选择的文件共 ${formatBytes(totalBytes)}`,
      });
      return;
    }
    // 逐个上传：服务端按已用空间校验，并行会让校验失准
    for (const file of files) {
      await uploadFile(file, false);
    }
  }

  async function removeAttachment(attachmentId: string): Promise<void> {
    const targetId = draftId.value;
    if (targetId === null) {
      return;
    }
    const previousAttachments = attachments.value;
    attachments.value = previousAttachments.filter(({ id }) => id !== attachmentId);
    isPristine = false;
    try {
      await draftApi.removeAttachment(targetId, attachmentId);
    } catch (error) {
      attachments.value = previousAttachments;
      toasts.danger(describeFailure(error).message);
    }
  }

  // ---------- 关闭与删除 ----------

  function deactivate(): void {
    autosaver.cancel();
    draftId.value = null;
    bodyEditor = null;
    pendingFields = {};
    hasPendingBody = false;
    initialBodyHtml.value = '';
    attachments.value = [];
  }

  async function removeDraft(targetId: string): Promise<void> {
    await draftApi.remove(targetId);
    drafts.removeLocally(targetId);
  }

  /** 返回是否已经关闭；保存失败时保持打开，避免丢失内容 */
  async function close(): Promise<boolean> {
    const targetId = draftId.value;
    if (targetId === null) {
      return true;
    }
    if (isPristine) {
      deactivate();
      await removeDraft(targetId).catch(() => undefined);
      return true;
    }
    try {
      await save();
    } catch (error) {
      toasts.danger(`草稿没有保存成功：${describeFailure(error).message}`);
      return false;
    }
    deactivate();
    return true;
  }

  async function discard(targetId: string | null = draftId.value): Promise<void> {
    if (targetId === null) {
      return;
    }
    const isActiveDraft = targetId === draftId.value;
    if (!isActiveDraft || !isPristine) {
      const isConfirmed = await confirmations.ask({
        title: '删除这封草稿？',
        description: '草稿只保存在这台电脑上，删除后无法恢复。',
        confirmLabel: '删除草稿',
        isDanger: true,
      });
      if (!isConfirmed) {
        return;
      }
    }
    if (isActiveDraft) {
      deactivate();
    }
    try {
      await removeDraft(targetId);
    } catch (error) {
      toasts.danger(describeFailure(error).message);
    }
  }

  // ---------- 发送 ----------

  async function confirmSending(): Promise<boolean> {
    const writtenText = extractWrittenText(bodyEditor?.readHtml() ?? initialBodyHtml.value);
    if (visibleAttachments.value.length === 0 && ATTACHMENT_MENTION.test(`${fields.value.subject}\n${writtenText}`) && mode.value !== 'forward') {
      return confirmations.ask({
        title: '忘记添加附件了吗？',
        description: '邮件里提到了附件，但还没有添加任何文件。',
        confirmLabel: '仍然寄出',
      });
    }
    if (!fields.value.subject.trim()) {
      return confirmations.ask({
        title: '不写主题就寄出吗？',
        description: '没有主题的邮件容易被忽略，也更容易被当成垃圾邮件。',
        confirmLabel: '仍然寄出',
      });
    }
    return true;
  }

  /**
   * 返回是否已进入发送流程；失败原因通过提示告知。
   * beforeDeparture 用来播放盖戳动画，在各项确认之后、真正寄出之前执行。
   */
  async function send(beforeDeparture: () => Promise<void>): Promise<boolean> {
    const targetId = draftId.value;
    if (targetId === null || isSending.value) {
      return false;
    }
    if (pendingUploads.value.length > 0) {
      toasts.info('附件还没有添加完，请稍等');
      return false;
    }
    if (!(await confirmSending())) {
      return false;
    }
    isSending.value = true;
    try {
      // 引用的原文在载入编辑器时才净化，即使没有改动也要把净化后的版本存回去再寄出
      hasPendingBody = true;
      await Promise.all([save(), beforeDeparture()]);
      const queuedDraft = await draftApi.send(targetId);
      drafts.upsert(queuedDraft);
      dispatch.value = { draft: queuedDraft, origin: 'composer' };
      deactivate();
      announceQueued(queuedDraft);
      return true;
    } catch (error) {
      const { message, detail } = describeFailure(error);
      toasts.danger(message, { detail });
      return false;
    } finally {
      isSending.value = false;
    }
  }

  /** 阅读区底部的快速回复：不打开写信窗，失败时内容留在草稿里 */
  async function sendQuickReply(message: MessageSummaryDto, text: string): Promise<boolean> {
    try {
      const draft = await draftApi.create({ mode: 'reply', accountId: message.accountId, sourceMessageId: message.id });
      await draftApi.update(draft.id, { bodyHtml: prependPlainText(draft.bodyHtml, text) });
      const queuedDraft = await draftApi.send(draft.id);
      drafts.upsert(queuedDraft);
      dispatch.value = { draft: queuedDraft, origin: 'quick-reply' };
      announceQueued(queuedDraft);
      return true;
    } catch (error) {
      const { message: failureMessage, detail } = describeFailure(error);
      toasts.danger(failureMessage, { detail });
      return false;
    }
  }

  function finishDispatch(): void {
    dispatch.value = null;
  }

  function announceQueued(draft: DraftDto): void {
    const remainingMs = (draft.sendAt ?? 0) - Date.now();
    const key = getDeliveryToastKey(draft.id);
    if (remainingMs > 0) {
      toasts.info('信已封好，马上寄出', { key, durationMs: remainingMs, action: { label: '撤回', run: () => cancelSend(draft.id) } });
    } else {
      toasts.info('正在寄出…', { key, durationMs: null });
    }
  }

  /** 撤回后回到编辑状态；已经打开着别的信时，撤回的留在草稿里 */
  async function cancelSend(targetId: string): Promise<void> {
    try {
      const draft = await draftApi.cancelSend(targetId);
      drafts.upsert(draft);
      if (isOpen.value) {
        toasts.info('已撤回，保存在草稿里');
      } else {
        activate(draft, { isNew: false });
      }
    } catch (error) {
      toasts.danger(describeFailure(error).message);
    }
  }

  return {
    draftId,
    mode,
    fields,
    initialBodyHtml,
    attachments,
    visibleAttachments,
    attachmentBytes,
    pendingUploads,
    windowMode,
    saveState,
    isOpen,
    isOpening,
    isSending,
    dispatch,
    openNew,
    openFromMessage,
    openDraft,
    registerEditor,
    updateFields,
    markBodyChanged,
    save,
    saveQuietly,
    resumeSaving,
    uploadFile,
    attachFiles,
    removeAttachment,
    close,
    discard,
    send,
    sendQuickReply,
    finishDispatch,
    cancelSend,
  };
});

import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type {
  CreateDraftBody,
  DraftAttachmentDto,
  DraftDto,
  DraftMode,
  MailAddress,
  UpdateDraftBody,
} from '@volant/shared/contracts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { DraftRepository } from '../database/repositories/draft-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import {
  buildBlankBody,
  buildForwardBody,
  buildForwardSubject,
  buildReferences,
  buildReplyBody,
  buildReplySubject,
  collectContentIds,
  extractBodyHtml,
  resolveReplyRecipients,
} from '../mail/outgoing/quote-builder.ts';
import type { AccountRecord } from '../models/account-record.ts';
import type { DraftAttachmentRecord, DraftRecord } from '../models/draft-record.ts';
import type { AttachmentRecord, MessageBody, MessageRecord } from '../models/message-record.ts';
import { AppError } from '../utils/app-error.ts';
import { sanitizeFileName } from '../utils/file-name.ts';
import type { AttachmentService } from './attachment-service.ts';
import type { DraftAttachmentStore } from './draft-attachment-store.ts';
import type { MessageService } from './message-service.ts';

export interface AttachmentUpload {
  fileName: string;
  contentType: string;
  isInline: boolean;
  content: Readable;
}

interface DraftServiceDependencies {
  accounts: AccountRepository;
  drafts: DraftRepository;
  messages: MessageRepository;
  messageService: MessageService;
  attachmentService: AttachmentService;
  attachmentStore: DraftAttachmentStore;
  events: EventBus;
  maxAttachmentBytes: number;
}

function toAttachmentDto(attachment: DraftAttachmentRecord): DraftAttachmentDto {
  return {
    id: attachment.id,
    fileName: attachment.fileName,
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
    isInline: attachment.isInline,
    contentId: attachment.contentId,
  };
}

/** 草稿的创建、编辑与附件。发送流程由 DeliveryService 负责 */
export class DraftService {
  readonly #dependencies: DraftServiceDependencies;

  constructor(dependencies: DraftServiceDependencies) {
    this.#dependencies = dependencies;
  }

  list(): DraftDto[] {
    return this.#dependencies.drafts.list().map((draft) => this.toDto(draft));
  }

  get(draftId: string): DraftDto {
    return this.toDto(this.#requireDraft(draftId));
  }

  async create({ mode, accountId, sourceMessageId, to }: CreateDraftBody): Promise<DraftDto> {
    if (mode === 'new') {
      const account = this.#resolveAccount(accountId);
      const draft = this.#buildDraft(account, mode, { to: to ?? [], bodyHtml: buildBlankBody(account.signatureHtml) });
      return this.#persist(draft);
    }
    const source = sourceMessageId === null ? null : this.#dependencies.messages.findById(sourceMessageId);
    if (!source) {
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    return this.#createFromMessage(mode, source);
  }

  update(draftId: string, changes: UpdateDraftBody): DraftDto {
    const draft = this.requireEditable(draftId);
    if (changes.accountId !== undefined) {
      this.#resolveAccount(changes.accountId);
    }
    const updatedDraft: DraftRecord = {
      ...draft,
      accountId: changes.accountId ?? draft.accountId,
      to: changes.to ?? draft.to,
      cc: changes.cc ?? draft.cc,
      bcc: changes.bcc ?? draft.bcc,
      subject: changes.subject ?? draft.subject,
      bodyHtml: changes.bodyHtml ?? draft.bodyHtml,
      // 用户已经着手修改，上一次的失败提示不再适用
      status: 'editing',
      failure: null,
      updatedAt: Date.now(),
    };
    return this.#persist(updatedDraft);
  }

  async remove(draftId: string): Promise<void> {
    this.requireEditable(draftId);
    await this.discard(draftId);
    this.#dependencies.events.publish({ type: 'draft.removed', draftId });
  }

  async addAttachment(draftId: string, upload: AttachmentUpload): Promise<DraftAttachmentDto> {
    this.requireEditable(draftId);
    const usedBytes = this.#dependencies.drafts
      .listAttachments(draftId)
      .reduce((total, attachment) => total + attachment.sizeBytes, 0);
    const attachment = await this.#storeAttachment(draftId, upload, {
      contentId: `${randomUUID()}@volant`,
      maxBytes: this.#dependencies.maxAttachmentBytes - usedBytes,
    });
    return toAttachmentDto(attachment);
  }

  async removeAttachment(draftId: string, attachmentId: string): Promise<void> {
    this.requireEditable(draftId);
    const attachment = this.#requireAttachment(draftId, attachmentId);
    this.#dependencies.drafts.deleteAttachment(attachmentId);
    await this.#dependencies.attachmentStore.remove(attachment.storagePath);
  }

  locateAttachment(draftId: string, attachmentId: string): { attachment: DraftAttachmentRecord; filePath: string } {
    const attachment = this.#requireAttachment(draftId, attachmentId);
    return { attachment, filePath: this.#dependencies.attachmentStore.resolve(attachment.storagePath) };
  }

  // ---------- 供发送流程使用 ----------

  requireEditable(draftId: string): DraftRecord {
    const draft = this.#requireDraft(draftId);
    if (draft.status === 'queued' || draft.status === 'sending') {
      throw new AppError('DRAFT_NOT_EDITABLE');
    }
    return draft;
  }

  /** 更新发送状态并通知界面 */
  transition(draft: DraftRecord, state: Pick<DraftRecord, 'status' | 'sendAt' | 'failure'>): DraftRecord {
    const updatedDraft = { ...draft, ...state };
    this.#persist(updatedDraft);
    return updatedDraft;
  }

  async discard(draftId: string): Promise<void> {
    this.#dependencies.drafts.delete(draftId);
    await this.#dependencies.attachmentStore.removeDraft(draftId);
  }

  async removeOrphanedFiles(): Promise<void> {
    await this.#dependencies.attachmentStore.removeOrphans(
      new Set(this.#dependencies.drafts.list().map((draft) => draft.id)),
    );
  }

  toDto(draft: DraftRecord): DraftDto {
    return {
      id: draft.id,
      accountId: draft.accountId,
      mode: draft.mode,
      sourceMessageId: draft.sourceMessageId,
      to: draft.to,
      cc: draft.cc,
      bcc: draft.bcc,
      subject: draft.subject,
      bodyHtml: draft.bodyHtml,
      attachments: this.#dependencies.drafts.listAttachments(draft.id).map(toAttachmentDto),
      status: draft.status,
      sendAt: draft.sendAt,
      failure: draft.failure,
      updatedAt: draft.updatedAt,
    };
  }

  // ---------- 内部 ----------

  async #createFromMessage(mode: Exclude<DraftMode, 'new'>, source: MessageRecord): Promise<DraftDto> {
    const account = this.#resolveAccount(source.accountId);
    if (mode === 'edit') {
      const existingDraft = this.#dependencies.drafts
        .list()
        .find((draft) => draft.mode === 'edit' && draft.sourceMessageId === source.id);
      if (existingDraft) {
        return this.toDto(existingDraft);
      }
    }
    const body = await this.#dependencies.messageService.loadBody(source);
    const draft = this.#buildDraft(account, mode, {
      sourceMessageId: source.id,
      ...this.#deriveContent(mode, source, body, account),
    });
    this.#dependencies.drafts.save(draft);
    try {
      await this.#copyAttachments(mode, source, draft);
    } catch (error) {
      await this.discard(draft.id);
      throw error;
    }
    return this.#persist(draft);
  }

  #deriveContent(
    mode: Exclude<DraftMode, 'new'>,
    source: MessageRecord,
    body: MessageBody,
    account: AccountRecord,
  ): Partial<DraftRecord> {
    switch (mode) {
      case 'reply':
      case 'reply-all':
        return {
          ...resolveReplyRecipients(source, account.email, mode === 'reply-all'),
          subject: buildReplySubject(source.subject),
          bodyHtml: buildReplyBody(source, body, account.signatureHtml),
          inReplyTo: source.messageIdHeader,
          references: buildReferences(source),
        };
      case 'forward':
        return {
          subject: buildForwardSubject(source.subject),
          bodyHtml: buildForwardBody(source, body, account.signatureHtml),
          references: buildReferences(source),
        };
      case 'edit':
        return {
          to: source.to,
          cc: source.cc,
          bcc: source.bcc,
          subject: source.subject,
          bodyHtml: extractBodyHtml(body),
          inReplyTo: source.references.at(-1) ?? '',
          references: source.references,
        };
    }
  }

  /** 转发与续写需要全部附件；回复只需要引用内容里出现的内嵌图片 */
  async #copyAttachments(mode: DraftMode, source: MessageRecord, draft: DraftRecord): Promise<void> {
    const { messages, attachmentService } = this.#dependencies;
    const referencedContentIds = collectContentIds(draft.bodyHtml);
    const isReferenced = ({ contentId }: AttachmentRecord): boolean => contentId !== null && referencedContentIds.has(contentId);
    const isReply = mode === 'reply' || mode === 'reply-all';
    for (const attachment of messages.listAttachments(source.id)) {
      const isInline = isReferenced(attachment);
      if (isReply && !isInline) {
        continue;
      }
      const { content } = await attachmentService.openAttachment(source.id, attachment.id);
      await this.#storeAttachment(
        draft.id,
        { fileName: attachment.fileName, contentType: attachment.contentType, isInline, content },
        { contentId: attachment.contentId ?? `${randomUUID()}@volant`, maxBytes: Number.POSITIVE_INFINITY },
      );
    }
  }

  async #storeAttachment(
    draftId: string,
    upload: AttachmentUpload,
    options: { contentId: string; maxBytes: number },
  ): Promise<DraftAttachmentRecord> {
    const attachmentId = randomUUID();
    const { attachmentStore, drafts } = this.#dependencies;
    const { storagePath, sizeBytes } = await attachmentStore.save({ draftId, attachmentId }, upload.content, options.maxBytes);
    const attachment: DraftAttachmentRecord = {
      id: attachmentId,
      draftId,
      fileName: sanitizeFileName(upload.fileName, '附件'),
      contentType: upload.contentType || 'application/octet-stream',
      sizeBytes,
      isInline: upload.isInline,
      contentId: options.contentId,
      storagePath,
    };
    drafts.insertAttachment(attachment);
    return attachment;
  }

  #buildDraft(account: AccountRecord, mode: DraftMode, content: Partial<DraftRecord>): DraftRecord {
    const noRecipients: MailAddress[] = [];
    return {
      id: randomUUID(),
      accountId: account.id,
      mode,
      sourceMessageId: null,
      to: noRecipients,
      cc: noRecipients,
      bcc: noRecipients,
      subject: '',
      bodyHtml: '',
      inReplyTo: '',
      references: [],
      status: 'editing',
      sendAt: null,
      failure: null,
      updatedAt: Date.now(),
      ...content,
    };
  }

  #persist(draft: DraftRecord): DraftDto {
    this.#dependencies.drafts.save(draft);
    const dto = this.toDto(draft);
    this.#dependencies.events.publish({ type: 'draft.updated', draft: dto });
    return dto;
  }

  #resolveAccount(accountId: string | null): AccountRecord {
    const account = accountId === null ? this.#dependencies.accounts.list()[0] : this.#dependencies.accounts.findById(accountId);
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND', accountId === null ? { message: '请先添加一个邮箱账户' } : {});
    }
    return account;
  }

  #requireDraft(draftId: string): DraftRecord {
    const draft = this.#dependencies.drafts.findById(draftId);
    if (!draft) {
      throw new AppError('DRAFT_NOT_FOUND');
    }
    return draft;
  }

  #requireAttachment(draftId: string, attachmentId: string): DraftAttachmentRecord {
    const attachment = this.#dependencies.drafts.findAttachment(draftId, attachmentId);
    if (!attachment) {
      throw new AppError('ATTACHMENT_NOT_FOUND');
    }
    return attachment;
  }
}

import type { DraftDto, MailAddress } from '@volant/shared/contracts';
import { getProvider, type ServerEndpoint } from '@volant/shared/providers';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { DraftRepository } from '../database/repositories/draft-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { isConnectivityFailure, mapMailError } from '../mail/mail-error-mapper.ts';
import { sendViaGraph } from '../mail/outgoing/graph-sender.ts';
import { type ComposedMail, composeMail } from '../mail/outgoing/mime-composer.ts';
import { connectSmtp, isSameEndpoint } from '../mail/outgoing/smtp-connector.ts';
import type { DeliveryReceipt } from '../mail/outgoing/smtp-session.ts';
import type { AccountRecord } from '../models/account-record.ts';
import type { DraftRecord } from '../models/draft-record.ts';
import { AppError } from '../utils/app-error.ts';
import { calculateBackoff } from '../utils/async-control.ts';
import type { Logger } from '../utils/logger.ts';
import type { CredentialService } from './credential-service.ts';
import type { DraftService } from './draft-service.ts';
import type { OperationService } from './operation-service.ts';
import type { PreferenceService } from './preference-service.ts';
import type { SentArchiveService } from './sent-archive-service.ts';

const ADDRESS_PATTERN = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+$/;

interface DeliveryServiceDependencies {
  accounts: AccountRepository;
  drafts: DraftRepository;
  messages: MessageRepository;
  draftService: DraftService;
  credentialService: CredentialService;
  operationService: OperationService;
  sentArchive: SentArchiveService;
  preferences: PreferenceService;
  events: EventBus;
  logger: Logger;
  graphSendMailUrl: string;
}

/** 同一线路的其他端口可作为备用；自定义服务器只使用用户填写的地址 */
export function listSmtpCandidates(account: Pick<AccountRecord, 'providerId' | 'smtp'>): ServerEndpoint[] {
  const siblingEndpoints = getProvider(account.providerId)
    .serverProfiles.filter((profile) => profile.smtp.some((endpoint) => endpoint.host === account.smtp.host))
    .flatMap((profile) => profile.smtp)
    .filter((endpoint) => !isSameEndpoint(endpoint, account.smtp));
  return [account.smtp, ...siblingEndpoints];
}

function collectRecipients(draft: DraftRecord): MailAddress[] {
  return [...draft.to, ...draft.cc, ...draft.bcc];
}

/**
 * 发送流程：编辑 → 排队（可撤回）→ 投递 → 完成或失败。
 * 核心约束是绝不重复投递：只有确认服务器尚未收到内容时才会自动重试。
 */
export class DeliveryService {
  readonly #dependencies: DeliveryServiceDependencies;
  readonly #timers = new Map<string, NodeJS.Timeout>();
  readonly #activeDeliveries = new Map<string, Promise<void>>();
  readonly #connectAttempts = new Map<string, number>();

  constructor(dependencies: DeliveryServiceDependencies) {
    this.#dependencies = dependencies;
    dependencies.events.subscribe((event) => {
      if (event.type === 'account.updated' && event.account.status === 'online') {
        this.#retryAfterReconnect(event.account.id);
      }
    });
  }

  /** 进入排队，撤回期结束后自动投递 */
  queue(draftId: string): DraftDto {
    const { draftService, preferences } = this.#dependencies;
    const draft = draftService.requireEditable(draftId);
    this.#validateRecipients(draft);
    this.#connectAttempts.delete(draftId);
    const delayMs = preferences.current.undoSendSeconds * 1000;
    const queuedDraft = draftService.transition(draft, { status: 'queued', sendAt: Date.now() + delayMs, failure: null });
    this.#schedule(draftId, delayMs);
    return draftService.toDto(queuedDraft);
  }

  cancel(draftId: string): DraftDto {
    const { drafts, draftService } = this.#dependencies;
    const draft = drafts.findById(draftId);
    if (draft?.status !== 'queued') {
      throw new AppError('SEND_NOT_CANCELLABLE');
    }
    this.#cancelTimer(draftId);
    return draftService.toDto(draftService.transition(draft, { status: 'editing', sendAt: null, failure: null }));
  }

  /** 启动时恢复：排队中的继续发送；投递中途退出的无法判断结果，交给用户确认 */
  resume(): void {
    const { drafts, draftService } = this.#dependencies;
    for (const draft of drafts.listByStatus('sending')) {
      const failure = new AppError('DELIVERY_UNCERTAIN').toFailure();
      draftService.transition(draft, { status: 'failed', sendAt: null, failure });
    }
    for (const draft of drafts.listByStatus('queued')) {
      this.#schedule(draft.id, Math.max(0, (draft.sendAt ?? 0) - Date.now()));
    }
  }

  /** 退出前立即发出仍在撤回期内的邮件，用户点过“发送”就不应该因为关窗而耽搁 */
  async flush(): Promise<void> {
    for (const draft of this.#dependencies.drafts.listByStatus('queued')) {
      if (!draft.failure) {
        void this.#deliver(draft.id);
      }
    }
    await Promise.all(this.#activeDeliveries.values());
  }

  stop(): void {
    for (const draftId of [...this.#timers.keys()]) {
      this.#cancelTimer(draftId);
    }
  }

  // ---------- 投递 ----------

  #deliver(draftId: string): Promise<void> {
    this.#cancelTimer(draftId);
    const activeDelivery = this.#activeDeliveries.get(draftId);
    if (activeDelivery) {
      return activeDelivery;
    }
    const delivery = this.#performDelivery(draftId).finally(() => this.#activeDeliveries.delete(draftId));
    this.#activeDeliveries.set(draftId, delivery);
    return delivery;
  }

  async #performDelivery(draftId: string): Promise<void> {
    const { drafts, accounts, draftService, logger } = this.#dependencies;
    const queuedDraft = drafts.findById(draftId);
    const account = queuedDraft ? accounts.findById(queuedDraft.accountId) : null;
    if (queuedDraft?.status !== 'queued' || !account) {
      return;
    }
    const draft = draftService.transition(queuedDraft, { status: 'sending', sendAt: null, failure: null });
    try {
      const mail = await this.#compose(draft, account);
      const receipt = await this.#transmit(account, mail);
      await this.#complete(draft, account, mail, receipt);
    } catch (error) {
      const failure = mapMailError(error);
      logger.warn({ draftId, code: failure.code, detail: failure.detail }, '邮件未能发出');
      this.#handleFailure(draft, failure);
    }
  }

  async #compose(draft: DraftRecord, account: AccountRecord): Promise<ComposedMail> {
    const { drafts, draftService } = this.#dependencies;
    const attachments = drafts.listAttachments(draft.id).map((attachment) => ({
      fileName: attachment.fileName,
      contentType: attachment.contentType,
      isInline: attachment.isInline,
      contentId: attachment.contentId,
      filePath: draftService.locateAttachment(draft.id, attachment.id).filePath,
    }));
    try {
      return await composeMail({
        from: { name: account.displayName, address: account.email },
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        subject: draft.subject,
        bodyHtml: draft.bodyHtml,
        inReplyTo: draft.inReplyTo,
        references: draft.references,
        attachments,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new AppError('ATTACHMENT_NOT_FOUND', { message: '附件文件已经不在了，请移除后重新添加', cause: error });
      }
      throw error;
    }
  }

  async #transmit(account: AccountRecord, mail: ComposedMail): Promise<DeliveryReceipt> {
    const { credentialService, accounts, graphSendMailUrl } = this.#dependencies;
    if (account.outgoingChannel === 'graph') {
      await sendViaGraph(graphSendMailUrl, await credentialService.resolveGraphAccessToken(account.id), mail.archiveCopy);
      return { rejectedRecipients: [] };
    }
    const options = await credentialService.resolveSmtpConnection(account);
    const { session, endpoint } = await connectSmtp(options, listSmtpCandidates(account));
    if (!isSameEndpoint(endpoint, account.smtp)) {
      accounts.updateSmtpEndpoint(account.id, endpoint);
    }
    try {
      return await session.send(mail.envelope, mail.raw);
    } finally {
      session.close();
    }
  }

  /** 到这里邮件已经寄出，后续任何一步出错都不能把状态退回“失败”，否则用户会重发 */
  async #complete(draft: DraftRecord, account: AccountRecord, mail: ComposedMail, receipt: DeliveryReceipt): Promise<void> {
    const { draftService, sentArchive, events, logger } = this.#dependencies;
    this.#connectAttempts.delete(draft.id);
    try {
      const isSavedByServer = getProvider(account.providerId).traits.savesSentCopy || account.outgoingChannel === 'graph';
      await sentArchive.archive(account.id, mail, isSavedByServer);
      this.#updateSourceMessage(draft);
    } catch (error) {
      logger.error({ err: error, draftId: draft.id }, '邮件已寄出，但善后处理没有全部完成');
    }
    await draftService.discard(draft.id).catch((error: unknown) => {
      logger.warn({ err: error, draftId: draft.id }, '草稿文件清理失败，下次启动时会重试');
    });
    events.publish({
      type: 'draft.sent',
      draftId: draft.id,
      accountId: account.id,
      subject: draft.subject,
      rejectedRecipients: receipt.rejectedRecipients,
    });
  }

  #updateSourceMessage(draft: DraftRecord): void {
    const { messages, operationService } = this.#dependencies;
    const source = draft.sourceMessageId === null ? null : messages.findById(draft.sourceMessageId);
    if (!source) {
      return;
    }
    switch (draft.mode) {
      case 'reply':
      case 'reply-all':
        operationService.updateFlags([source], { isAnswered: true });
        break;
      case 'forward':
        operationService.updateFlags([source], { isForwarded: true });
        break;
      case 'edit':
        operationService.deletePermanently([source]);
        break;
      case 'new':
        break;
    }
  }

  #handleFailure(draft: DraftRecord, failure: AppError): void {
    const { draftService } = this.#dependencies;
    const { maxConnectAttempts, connectRetry } = MAIL_POLICY.delivery;
    const attemptCount = (this.#connectAttempts.get(draft.id) ?? 0) + 1;
    const isUndelivered = isConnectivityFailure(failure) || failure.code === 'MAIL_RATE_LIMITED';
    if (isUndelivered && attemptCount < maxConnectAttempts) {
      this.#connectAttempts.set(draft.id, attemptCount);
      const delayMs = calculateBackoff(attemptCount - 1, connectRetry);
      draftService.transition(draft, { status: 'queued', sendAt: Date.now() + delayMs, failure: failure.toFailure() });
      this.#schedule(draft.id, delayMs);
      return;
    }
    this.#connectAttempts.delete(draft.id);
    draftService.transition(draft, { status: 'failed', sendAt: null, failure: failure.toFailure() });
  }

  /** 网络恢复后立即补发，不必等满退避时间 */
  #retryAfterReconnect(accountId: string): void {
    for (const draft of this.#dependencies.drafts.listByStatus('queued')) {
      if (draft.accountId === accountId && draft.failure) {
        void this.#deliver(draft.id);
      }
    }
  }

  #validateRecipients(draft: DraftRecord): void {
    const recipients = collectRecipients(draft);
    if (recipients.length === 0) {
      throw new AppError('RECIPIENT_REQUIRED');
    }
    const invalidRecipient = recipients.find(({ address }) => !ADDRESS_PATTERN.test(address));
    if (invalidRecipient) {
      throw new AppError('RECIPIENT_INVALID', { message: `收件人地址格式不正确：${invalidRecipient.address}` });
    }
  }

  #schedule(draftId: string, delayMs: number): void {
    this.#cancelTimer(draftId);
    this.#timers.set(
      draftId,
      setTimeout(() => void this.#deliver(draftId), delayMs),
    );
  }

  #cancelTimer(draftId: string): void {
    clearTimeout(this.#timers.get(draftId));
    this.#timers.delete(draftId);
  }
}

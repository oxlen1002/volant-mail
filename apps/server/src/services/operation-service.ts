import { randomUUID } from 'node:crypto';
import type { OperationReceiptDto } from '@volant/shared/contracts';
import type { ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { Database } from '../database/database.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { OperationRepository } from '../database/repositories/operation-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { searchUids } from '../mail/imap/uid-search.ts';
import { isConnectivityFailure, mapMailError, requiresUserAction } from '../mail/mail-error-mapper.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import type { MessageRecord } from '../models/message-record.ts';
import type { OperationPayload, OperationRecord } from '../models/operation-record.ts';
import { AppError } from '../utils/app-error.ts';
import { calculateBackoff, chunk } from '../utils/async-control.ts';
import type { Logger } from '../utils/logger.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

export interface FlagChanges {
  isRead?: boolean | undefined;
  isStarred?: boolean | undefined;
  isAnswered?: true | undefined;
  isForwarded?: true | undefined;
}

const FLAG_DEFINITIONS = {
  isRead: { column: 'is_read', imapFlag: '\\Seen' },
  isStarred: { column: 'is_starred', imapFlag: '\\Flagged' },
  isAnswered: { column: 'is_answered', imapFlag: '\\Answered' },
  isForwarded: { column: 'is_forwarded', imapFlag: '$Forwarded' },
} as const satisfies Record<keyof FlagChanges, { column: string; imapFlag: string }>;

/** 单条 STORE 命令携带的 UID 数量，过长会被部分服务器拒绝 */
const MAX_UIDS_PER_COMMAND = 500;

/** 不设定时器，等账户重新在线后由事件触发 */
const WAIT_UNTIL_ONLINE = Number.POSITIVE_INFINITY;

interface OperationServiceDependencies {
  database: Database;
  operations: OperationRepository;
  messages: MessageRepository;
  folders: FolderRepository;
  coordinator: SyncCoordinator;
  events: EventBus;
  logger: Logger;
}

function groupByFolder(messages: MessageRecord[]): Map<number, MessageRecord[]> {
  return Map.groupBy(messages, (message) => message.folderId);
}

function countUnread(messages: MessageRecord[]): number {
  return messages.filter((message) => !message.isRead).length;
}

/**
 * 本地优先的操作队列。
 * 用户的每个动作先立即作用于本地数据，再按顺序同步到服务器；
 * 断网时留在队列里，恢复后继续；移动与删除在宽限期内可以整批撤销。
 */
export class OperationService {
  readonly #dependencies: OperationServiceDependencies;
  readonly #timers = new Map<string, NodeJS.Timeout>();
  readonly #activeRuns = new Map<string, Promise<void>>();

  constructor(dependencies: OperationServiceDependencies) {
    this.#dependencies = dependencies;
    dependencies.events.subscribe((event) => {
      if (event.type === 'account.updated' && event.account.status === 'online') {
        void this.#process(event.account.id);
      }
    });
  }

  updateFlags(messages: MessageRecord[], changes: FlagChanges): void {
    const { database, messages: messageRepository, folders } = this.#dependencies;
    const changedFlags = (Object.keys(FLAG_DEFINITIONS) as Array<keyof FlagChanges>).filter(
      (flag) => changes[flag] !== undefined,
    );
    for (const [folderId, group] of groupByFolder(messages)) {
      // 状态本就一致的邮件无需再通知服务器
      const affectedMessages = group.filter((message) => changedFlags.some((flag) => message[flag] !== changes[flag]));
      const [firstMessage] = affectedMessages;
      if (!firstMessage) {
        continue;
      }
      const { accountId } = firstMessage;
      const messageIds = affectedMessages.map((message) => message.id);
      const listImapFlags = (isAdded: boolean): string[] =>
        changedFlags.filter((flag) => changes[flag] === isAdded).map((flag) => FLAG_DEFINITIONS[flag].imapFlag);
      database.transaction(() => {
        for (const flag of changedFlags) {
          messageRepository.setFlag(messageIds, FLAG_DEFINITIONS[flag].column, changes[flag] === true);
        }
        if (changes.isRead !== undefined) {
          const unreadCount = countUnread(affectedMessages);
          const unreadDelta = changes.isRead ? -unreadCount : affectedMessages.length - unreadCount;
          folders.adjustCounts(folderId, { total: 0, unread: unreadDelta });
        }
        this.#enqueue(randomUUID(), accountId, Date.now(), {
          ...this.#describeFolder(folderId),
          kind: 'update-flags',
          uids: affectedMessages.map((message) => message.uid),
          add: listImapFlags(true),
          remove: listImapFlags(false),
        });
      });
      this.#publishChange(accountId, folderId);
      void this.#process(accountId);
    }
  }

  /** 以上次同步时见过的最大 UID 为界，用户还没看到的新邮件不会被误标 */
  markAllRead(targetFolders: FolderRecord[]): void {
    const { database, messages, folders } = this.#dependencies;
    for (const folder of targetFolders) {
      const throughUid = this.#findHighestSeenUid(folder);
      if (throughUid < 1) {
        continue;
      }
      database.transaction(() => {
        messages.markReadThrough(folder.id, throughUid);
        folders.updateCounts(folder.id, { totalCount: folder.totalCount, unreadCount: 0 });
        this.#enqueue(randomUUID(), folder.accountId, Date.now(), {
          ...this.#describeFolder(folder.id),
          kind: 'mark-all-read',
          throughUid,
        });
      });
      this.#publishChange(folder.accountId, folder.id);
      void this.#process(folder.accountId);
    }
  }

  /** 已经位于目标文件夹的邮件会被忽略 */
  move(messages: MessageRecord[], targetByAccount: Map<string, FolderRecord>): OperationReceiptDto {
    const movableMessages = messages.filter((message) => {
      const targetFolder = targetByAccount.get(message.accountId);
      return targetFolder !== undefined && targetFolder.id !== message.folderId;
    });
    return this.#hideAndEnqueue(movableMessages, (folderId, group, accountId) => ({
      ...this.#describeFolder(folderId),
      kind: 'move',
      uids: group.map((message) => message.uid),
      targetFolderId: targetByAccount.get(accountId)?.id ?? folderId,
    }));
  }

  deletePermanently(messages: MessageRecord[]): OperationReceiptDto {
    return this.#hideAndEnqueue(messages, (folderId, group) => ({
      ...this.#describeFolder(folderId),
      kind: 'delete',
      uids: group.map((message) => message.uid),
    }));
  }

  /** 只要还没到执行时间就一定没有发往服务器，可以放心撤回 */
  undo(batchId: string): void {
    const { operations } = this.#dependencies;
    const reversibleOperations = operations.listByBatch(batchId).filter((operation) => operation.executeAt > Date.now());
    if (reversibleOperations.length === 0) {
      throw new AppError('OPERATION_NOT_REVERSIBLE');
    }
    for (const operation of reversibleOperations) {
      this.#restoreHiddenMessages(operation);
    }
  }

  /** 退出前结束撤销期并尽力执行完；来不及的部分留在队列，下次启动继续 */
  async flush(): Promise<void> {
    this.#dependencies.operations.expireUndoWindow(Date.now());
    await Promise.all(this.#dependencies.operations.listAccountIds().map((accountId) => this.#process(accountId)));
  }

  stop(): void {
    for (const accountId of [...this.#timers.keys()]) {
      this.#cancelTimer(accountId);
    }
  }

  // ---------- 队列执行 ----------

  #hideAndEnqueue(
    messages: MessageRecord[],
    createPayload: (folderId: number, group: MessageRecord[], accountId: string) => OperationPayload,
  ): OperationReceiptDto {
    const batchId = randomUUID();
    const undoUntil = Date.now() + MAIL_POLICY.operationUndoMs;
    const { database, messages: messageRepository, folders } = this.#dependencies;
    for (const [folderId, group] of groupByFolder(messages)) {
      const accountId = group[0]?.accountId ?? '';
      database.transaction(() => {
        const operationId = this.#enqueue(batchId, accountId, undoUntil, createPayload(folderId, group, accountId));
        messageRepository.assignPendingOperation(
          group.map((message) => message.id),
          operationId,
        );
        folders.adjustCounts(folderId, { total: -group.length, unread: -countUnread(group) });
      });
      this.#publishChange(accountId, folderId);
      void this.#process(accountId);
    }
    return { batchId, affectedCount: messages.length, undoUntil };
  }

  #enqueue(batchId: string, accountId: string, executeAt: number, payload: OperationPayload): number {
    return this.#dependencies.operations.insert({ batchId, accountId, executeAt, payload });
  }

  /** 每个账户同一时刻只有一个处理循环，保证操作严格有序 */
  #process(accountId: string): Promise<void> {
    const activeRun = this.#activeRuns.get(accountId);
    if (activeRun) {
      return activeRun;
    }
    this.#cancelTimer(accountId);
    const operation = this.#dependencies.operations.findFirst(accountId);
    if (!operation) {
      return Promise.resolve();
    }
    const remainingMs = operation.executeAt - Date.now();
    if (remainingMs > 0) {
      this.#schedule(accountId, remainingMs);
      return Promise.resolve();
    }
    const run = this.#drain(accountId, operation);
    this.#activeRuns.set(accountId, run);
    return run;
  }

  async #drain(accountId: string, firstOperation: OperationRecord): Promise<void> {
    let operation: OperationRecord | null = firstOperation;
    let waitMs = 0;
    while (operation && waitMs <= 0) {
      waitMs = await this.#attempt(operation);
      if (waitMs <= 0) {
        operation = this.#dependencies.operations.findFirst(accountId);
        waitMs = operation ? operation.executeAt - Date.now() : 0;
      }
    }
    // 与上面的队列检查处于同一个同步片段，期间不可能有新操作插入而被漏掉
    this.#activeRuns.delete(accountId);
    if (operation) {
      this.#schedule(accountId, waitMs);
    }
  }

  /** 返回 0 表示该操作已了结；否则返回多久之后重试 */
  async #attempt(operation: OperationRecord): Promise<number> {
    const { operations, logger } = this.#dependencies;
    try {
      await this.#execute(operation);
      operations.delete(operation.id);
      return 0;
    } catch (error) {
      const failure = mapMailError(error);
      logger.warn({ operationId: operation.id, ...failure.toLogFields() }, '操作未能同步到服务器');
      if (requiresUserAction(failure) || failure.code === 'ACCOUNT_NOT_FOUND') {
        return WAIT_UNTIL_ONLINE;
      }
      if (isConnectivityFailure(failure) || failure.code === 'MAIL_RATE_LIMITED') {
        return MAIL_POLICY.retry.offlineOperationDelayMs;
      }
      const isObsolete = failure.code === 'FOLDER_NOT_FOUND' || failure.code === 'MESSAGE_NOT_FOUND';
      if (isObsolete || operation.attemptCount + 1 >= MAIL_POLICY.retry.maxOperationAttempts) {
        this.#abandon(operation, failure);
        return 0;
      }
      operations.recordRejection(operation.id, failure.detail ?? failure.message);
      return calculateBackoff(operation.attemptCount, MAIL_POLICY.retry);
    }
  }

  async #execute({ id, accountId, payload }: OperationRecord): Promise<void> {
    const { coordinator } = this.#dependencies;
    const folder = this.#requireFolder(payload.folderId);
    await coordinator.runExclusively(folder.id, () =>
      coordinator.runInteractive(accountId, async (client) => {
        const lock = await client.getMailboxLock(folder.path);
        try {
          const currentUidValidity = client.mailbox ? String(client.mailbox.uidValidity) : null;
          if (currentUidValidity !== payload.uidValidity) {
            throw new AppError('MESSAGE_NOT_FOUND', { detail: '服务器重建了这个文件夹，原操作已作废' });
          }
          await this.#applyToServer(client, id, payload);
        } finally {
          lock.release();
        }
      }),
    );
    if (payload.kind === 'move') {
      this.#refreshTargetFolder(payload.targetFolderId);
    }
  }

  /** 命令必须可重复执行：响应丢失时会换连接再发一次 */
  async #applyToServer(client: ImapFlow, operationId: number, payload: OperationPayload): Promise<void> {
    const { messages } = this.#dependencies;
    const requireSuccess = (result: unknown): void => {
      if (!result) {
        throw client.usable
          ? new AppError('MAIL_SERVER_ERROR', { detail: '服务器拒绝了这次操作' })
          : new AppError('MAIL_NETWORK_UNREACHABLE', { message: '与邮件服务器的连接已断开' });
      }
    };
    switch (payload.kind) {
      case 'update-flags': {
        const range = payload.uids.join(',');
        const supportedFlags = this.#filterSupportedFlags(client, payload.add);
        if (supportedFlags.length > 0) {
          requireSuccess(await client.messageFlagsAdd(range, supportedFlags, { uid: true, silent: true }));
        }
        if (payload.remove.length > 0) {
          requireSuccess(await client.messageFlagsRemove(range, payload.remove, { uid: true, silent: true }));
        }
        break;
      }
      case 'mark-all-read': {
        const unreadUids = await searchUids(client, { seen: false, uid: `1:${payload.throughUid}` });
        for (const uids of chunk(unreadUids, MAX_UIDS_PER_COMMAND)) {
          requireSuccess(await client.messageFlagsAdd(uids.join(','), ['\\Seen'], { uid: true, silent: true }));
        }
        break;
      }
      case 'move': {
        const targetFolder = this.#requireFolder(payload.targetFolderId);
        const result = await client.messageMove(payload.uids.join(','), targetFolder.path, { uid: true });
        requireSuccess(result);
        messages.completeMove(operationId, targetFolder.id, (result && result.uidMap) || new Map());
        break;
      }
      case 'delete':
        requireSuccess(await client.messageDelete(payload.uids.join(','), { uid: true }));
        messages.deleteByIds(messages.listByPendingOperation(operationId).map((message) => message.id));
        break;
    }
  }

  /** “已转发”等自定义标记并非所有服务器都支持，不支持时只在本地保留 */
  #filterSupportedFlags(client: ImapFlow, flags: string[]): string[] {
    const permanentFlags = client.mailbox ? client.mailbox.permanentFlags : undefined;
    if (!permanentFlags || permanentFlags.has('\\*')) {
      return flags;
    }
    return flags.filter((flag) => permanentFlags.has(flag));
  }

  /** 目标文件夹若曾同步过，立即刷新数量与列表；不支持 UIDPLUS 的服务器也靠这一步找回移动后的邮件 */
  #refreshTargetFolder(folderId: number): void {
    const { folders, coordinator, logger } = this.#dependencies;
    const targetFolder = folders.findById(folderId);
    if (targetFolder?.lastSyncedAt) {
      void coordinator.refreshFolders([targetFolder]).catch((error: unknown) => {
        logger.debug({ err: error, folderId }, '目标文件夹刷新失败，等待下次轮询');
      });
    }
  }

  /** 服务器始终拒绝时恢复本地显示，让用户看到真实状态 */
  #abandon(operation: OperationRecord, failure: AppError): void {
    this.#restoreHiddenMessages(operation);
    this.#dependencies.events.publish({
      type: 'operation.failed',
      accountId: operation.accountId,
      failure: failure.toFailure(),
    });
  }

  #restoreHiddenMessages({ id, accountId, payload }: OperationRecord): void {
    const { database, operations, messages, folders } = this.#dependencies;
    database.transaction(() => {
      const hiddenMessages = messages.listByPendingOperation(id);
      messages.releasePendingOperation(id);
      folders.adjustCounts(payload.folderId, { total: hiddenMessages.length, unread: countUnread(hiddenMessages) });
      operations.delete(id);
    });
    this.#publishChange(accountId, payload.folderId);
  }

  #schedule(accountId: string, delayMs: number): void {
    this.#cancelTimer(accountId);
    if (Number.isFinite(delayMs)) {
      const timer = setTimeout(() => void this.#process(accountId), delayMs);
      timer.unref();
      this.#timers.set(accountId, timer);
    }
  }

  #cancelTimer(accountId: string): void {
    clearTimeout(this.#timers.get(accountId));
    this.#timers.delete(accountId);
  }

  /** 本地总是从最新的一封开始同步，因此服务器没有报告 UIDNEXT 时，本地最新的一封就是界限；没有邮件时为 0 */
  #findHighestSeenUid(folder: FolderRecord): number {
    return folder.uidNext === null ? (this.#dependencies.messages.findHighestUid(folder.id) ?? 0) : folder.uidNext - 1;
  }

  #describeFolder(folderId: number): { folderId: number; uidValidity: string } {
    return { folderId, uidValidity: this.#requireFolder(folderId).uidValidity ?? '' };
  }

  #requireFolder(folderId: number): FolderRecord {
    const folder = this.#dependencies.folders.findById(folderId);
    if (!folder) {
      throw new AppError('FOLDER_NOT_FOUND');
    }
    return folder;
  }

  #publishChange(accountId: string, folderId: number): void {
    this.#dependencies.events.publish({ type: 'messages.changed', accountId, folderId });
    this.#dependencies.events.publish({ type: 'folders.changed', accountId });
  }
}

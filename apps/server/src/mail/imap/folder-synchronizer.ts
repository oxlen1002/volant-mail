import type { FetchMessageObject, ImapFlow, MailboxObject } from 'imapflow';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import type { FolderRepository } from '../../database/repositories/folder-repository.ts';
import type { CachedMessageState, MessageRepository } from '../../database/repositories/message-repository.ts';
import type { OperationRepository } from '../../database/repositories/operation-repository.ts';
import type { FolderRecord } from '../../models/folder-record.ts';
import type { MessageFlags } from '../../models/message-record.ts';
import type { OperationRecord } from '../../models/operation-record.ts';
import { AppError } from '../../utils/app-error.ts';
import { chunk } from '../../utils/async-control.ts';
import { BASIC_FETCH_QUERY, HEADER_FETCH_QUERY, toMessageFlags, toMessageHeader } from './message-mapper.ts';
import { fetchTolerantly, listSequences } from './tolerant-fetch.ts';
import { searchSequences, searchUids } from './uid-search.ts';

const { initialMessageCount, olderMessageCount, headerBatchSize, maxCatchUpCount, unreadableRetryIntervalMs } = MAIL_POLICY.sync;

export interface FolderSyncOutcome {
  isInitialSync: boolean;
  insertedIds: number[];
  hasChanges: boolean;
}

/** SELECT 时刻的快照。同步过程中服务器可能继续推送变化，必须以快照为准才不会漏掉中间的更新 */
interface MailboxSnapshot {
  uidValidity: string;
  uidNext: number | null;
  highestModseq: bigint | null;
  messageCount: number;
}

interface SyncWindow {
  oldestSyncedUid: number | null;
  hasOlder: boolean;
}

interface WindowChanges extends SyncWindow {
  insertedIds: number[];
  hasChanges: boolean;
}

/** 本地已改、尚未写到服务器的标记。合并服务器状态时遇到它们必须以本地为准 */
class PendingFlagChanges {
  readonly #uids = new Set<number>();
  #readThroughUid = 0;

  collect(operations: OperationRecord[], folderId: number): void {
    for (const { payload } of operations) {
      if (payload.folderId !== folderId) {
        continue;
      }
      if (payload.kind === 'update-flags') {
        for (const uid of payload.uids) {
          this.#uids.add(uid);
        }
      } else if (payload.kind === 'mark-all-read') {
        this.#readThroughUid = Math.max(this.#readThroughUid, payload.throughUid);
      }
    }
  }

  has(uid: number): boolean {
    return this.#uids.has(uid) || uid <= this.#readThroughUid;
  }

  /** 未缓存到本地的旧邮件也在“全部已读”的范围内 */
  isMarkedRead(uid: number): boolean {
    return uid <= this.#readThroughUid && !this.#uids.has(uid);
  }
}

interface FolderSynchronizerDependencies {
  folders: FolderRepository;
  messages: MessageRepository;
  operations: OperationRepository;
}

function takeSnapshot(mailbox: MailboxObject): MailboxSnapshot {
  return {
    uidValidity: String(mailbox.uidValidity),
    // ImapFlow 的类型声明里它总有值，实际上网易等服务器并不报告；RFC 3501 也写明它可能缺失
    uidNext: mailbox.uidNext ?? null,
    highestModseq: mailbox.noModseq ? null : (mailbox.highestModseq ?? null),
    messageCount: mailbox.exists,
  };
}

function fetchHeaders(client: ImapFlow, ids: readonly number[], byUid: boolean): Promise<FetchMessageObject[]> {
  return fetchTolerantly(client, ids, HEADER_FETCH_QUERY, { byUid, fallbackQuery: BASIC_FETCH_QUERY });
}

function areFlagsEqual(left: MessageFlags, right: MessageFlags): boolean {
  return (
    left.isRead === right.isRead &&
    left.isStarred === right.isStarred &&
    left.isAnswered === right.isAnswered &&
    left.isForwarded === right.isForwarded &&
    left.isDraft === right.isDraft
  );
}

/**
 * 单个文件夹的双向比对。
 * 本地只维护最近一段连续窗口，每次用“服务器 UID 集合”与“本地 UID 集合”求差：
 * 多出的补齐，消失的删除，因此中途断线或漏掉推送都能在下一次自动修复。
 */
export class FolderSynchronizer {
  readonly #folders: FolderRepository;
  readonly #messages: MessageRepository;
  readonly #operations: OperationRepository;
  /** 文件夹编号 → 上次重读“读不出的邮件”的时间 */
  readonly #unreadableRetriedAt = new Map<number, number>();

  constructor(dependencies: FolderSynchronizerDependencies) {
    this.#folders = dependencies.folders;
    this.#messages = dependencies.messages;
    this.#operations = dependencies.operations;
  }

  /** onBatchStored 在每批邮件头入库后触发，界面可以边同步边显示 */
  async synchronize(client: ImapFlow, folder: FolderRecord, onBatchStored: () => void): Promise<FolderSyncOutcome> {
    return this.#withMailbox(client, folder, async (snapshot) => {
      const isRebuilt = folder.uidValidity !== null && folder.uidValidity !== snapshot.uidValidity;
      if (isRebuilt) {
        this.#messages.deleteByFolder(folder.id);
      }
      // 上次可能同步到一半就断线，因此以完整同步过为准，不看有没有记下 UIDVALIDITY
      const isInitialSync = folder.lastSyncedAt === null || isRebuilt;
      const changes = isInitialSync
        ? await this.#fillInitialWindow(client, folder, snapshot, onBatchStored)
        : await this.#reconcileWindow(client, folder, snapshot, onBatchStored);
      const counts = await this.#countMessages(client, folder, snapshot);
      this.#folders.saveSyncState(folder.id, {
        uidValidity: snapshot.uidValidity,
        uidNext: snapshot.uidNext,
        highestModseq: snapshot.highestModseq?.toString() ?? null,
        oldestSyncedUid: changes.oldestSyncedUid,
        hasOlder: changes.hasOlder,
        ...counts,
      });
      const hasCountChanges = counts.totalCount !== folder.totalCount || counts.unreadCount !== folder.unreadCount;
      return {
        isInitialSync,
        insertedIds: changes.insertedIds,
        hasChanges: changes.hasChanges || hasCountChanges || isRebuilt,
      };
    });
  }

  /** 把窗口向更早的方向扩展一页，返回新增数量 */
  async loadOlder(client: ImapFlow, folder: FolderRecord): Promise<number> {
    const { oldestSyncedUid } = folder;
    if (!folder.hasOlder || oldestSyncedUid === null) {
      return 0;
    }
    return this.#withMailbox(client, folder, async (snapshot) => {
      if (snapshot.uidValidity !== folder.uidValidity || snapshot.messageCount === 0) {
        return 0;
      }
      const windowSequences = await searchSequences(client, { uid: `${oldestSyncedUid}:*` });
      const windowStart = windowSequences.reduce((lowest, sequence) => Math.min(lowest, sequence), snapshot.messageCount);
      const rangeStart = Math.max(1, windowStart - olderMessageCount);
      const fetchedMessages = await fetchHeaders(client, listSequences(rangeStart, windowStart), false);
      const olderMessages = fetchedMessages.filter((message) => message.uid < oldestSyncedUid);
      const insertedIds = this.#store(folder, olderMessages);
      this.#folders.extendWindow(folder.id, {
        oldestSyncedUid: olderMessages.reduce((lowest, message) => Math.min(lowest, message.uid), oldestSyncedUid),
        hasOlder: rangeStart > 1,
      });
      return insertedIds.length;
    });
  }

  /** 把服务器搜索命中的邮件补进本地，窗口范围保持不变 */
  async importMessages(client: ImapFlow, folder: FolderRecord, uids: number[]): Promise<number> {
    const unknownUids = this.#messages.filterUnknownUids(folder.id, uids);
    return this.#withMailbox(client, folder, async () => {
      const insertedIds = await this.#fetchAndStore(client, folder, unknownUids, () => undefined);
      return insertedIds.length;
    });
  }

  async #withMailbox<TResult>(
    client: ImapFlow,
    folder: FolderRecord,
    task: (snapshot: MailboxSnapshot) => Promise<TResult>,
  ): Promise<TResult> {
    const isAlreadySelected = client.mailbox !== false && client.mailbox.path === folder.path;
    const lock = await client.getMailboxLock(folder.path);
    try {
      // 已选中的邮箱需要重新 SELECT：网易等服务器不会在 NOOP 中告知新邮件
      const mailbox = isAlreadySelected ? await client.mailboxOpen(folder.path) : client.mailbox;
      if (!mailbox) {
        throw new AppError('MAIL_SERVER_ERROR', { detail: `无法打开文件夹 ${folder.path}` });
      }
      return await task(takeSnapshot(mailbox));
    } finally {
      lock.release();
    }
  }

  async #fillInitialWindow(
    client: ImapFlow,
    folder: FolderRecord,
    snapshot: MailboxSnapshot,
    onBatchStored: () => void,
  ): Promise<WindowChanges> {
    this.#folders.beginInitialSync(folder.id, snapshot.uidValidity);
    const hasLeftovers = this.#messages.findHighestUid(folder.id) !== null;
    const insertedIds: number[] = [];
    let oldestSyncedUid: number | null = null;
    const windowStart = Math.max(1, snapshot.messageCount - initialMessageCount + 1);
    // 从最新的一批开始，用户第一眼看到的总是最近的邮件
    for (let batchEnd = snapshot.messageCount; batchEnd >= windowStart; batchEnd -= headerBatchSize) {
      const batchStart = Math.max(windowStart, batchEnd - headerBatchSize + 1);
      const fetchedMessages = await fetchHeaders(client, listSequences(batchStart, batchEnd), false);
      insertedIds.push(...this.#store(folder, fetchedMessages));
      for (const { uid } of fetchedMessages) {
        oldestSyncedUid = Math.min(oldestSyncedUid ?? uid, uid);
      }
      onBatchStored();
    }
    const hasOlder = windowStart > 1;
    // 窗口已覆盖整个文件夹时下界取 1，后续收到的任何邮件都在窗口内
    const syncWindow: SyncWindow = { oldestSyncedUid: hasOlder ? oldestSyncedUid : 1, hasOlder };
    if (!hasLeftovers) {
      return { insertedIds, hasChanges: true, ...syncWindow };
    }
    // 上次没同步完就断线时留下的邮件，可能已经在别处删除或改了标记，需要完整比对一次
    const corrections = await this.#reconcileWindow(client, { ...folder, ...syncWindow, highestModseq: null }, snapshot, onBatchStored);
    return { ...corrections, insertedIds: [...insertedIds, ...corrections.insertedIds], hasChanges: true };
  }

  async #reconcileWindow(
    client: ImapFlow,
    folder: FolderRecord,
    snapshot: MailboxSnapshot,
    onBatchStored: () => void,
  ): Promise<WindowChanges> {
    const oldestSyncedUid = folder.oldestSyncedUid ?? 1;
    const pendingChanges = new PendingFlagChanges();
    pendingChanges.collect(this.#operations.listByAccount(folder.accountId), folder.id);
    const { serverUids, changedFlags } = await this.#readServerWindow(client, folder, snapshot, oldestSyncedUid);
    // 抓取期间用户可能又做了操作，合并前后两次的结果才能保证不覆盖
    pendingChanges.collect(this.#operations.listByAccount(folder.accountId), folder.id);

    const cachedStates = this.#messages.listCachedStates(folder.id, oldestSyncedUid);
    const cachedUids = new Set(cachedStates.map((state) => state.uid));
    const removedIds = cachedStates.filter((state) => !serverUids.has(state.uid) && !state.isHidden).map((state) => state.id);
    if (removedIds.length > 0) {
      this.#messages.deleteByIds(removedIds);
    }

    let updatedFlagCount = 0;
    for (const state of cachedStates) {
      const serverFlags = changedFlags.get(state.uid);
      if (serverFlags && !state.isHidden && !pendingChanges.has(state.uid) && !areFlagsEqual(state, serverFlags)) {
        this.#messages.updateServerFlags(state.id, serverFlags);
        updatedFlagCount += 1;
      }
    }

    const missingUids = [...serverUids].filter((uid) => !cachedUids.has(uid)).sort((left, right) => right - left);
    // 长时间未打开时积压过多，只补最近一段并重置窗口，更早的由用户滚动时再加载
    const shouldResetWindow = missingUids.length > maxCatchUpCount;
    const wantedUids = shouldResetWindow ? missingUids.slice(0, initialMessageCount) : missingUids;
    const fetchedIds = await this.#fetchAndStore(client, folder, wantedUids, onBatchStored);
    const unreadableStates = cachedStates.filter((state) => state.isUnreadable && !state.isHidden && serverUids.has(state.uid));
    const insertedIds = [...fetchedIds, ...(await this.#retryUnreadable(client, folder, unreadableStates))];
    return {
      insertedIds,
      hasChanges: insertedIds.length > 0 || removedIds.length > 0 || updatedFlagCount > 0,
      oldestSyncedUid: shouldResetWindow ? (wantedUids.at(-1) ?? oldestSyncedUid) : oldestSyncedUid,
      hasOlder: folder.hasOlder || shouldResetWindow,
    };
  }

  /** 服务器可能只是一时读不出。重新读到后换掉占位的那一条，并按新邮件对待，用户才会得到提醒 */
  async #retryUnreadable(client: ImapFlow, folder: FolderRecord, states: CachedMessageState[]): Promise<number[]> {
    const lastRetriedAt = this.#unreadableRetriedAt.get(folder.id) ?? 0;
    if (states.length === 0 || Date.now() - lastRetriedAt < unreadableRetryIntervalMs) {
      return [];
    }
    this.#unreadableRetriedAt.set(folder.id, Date.now());
    const recoveredMessages: FetchMessageObject[] = [];
    for (const { uid } of states) {
      recoveredMessages.push(...(await fetchTolerantly(client, [uid], HEADER_FETCH_QUERY, { byUid: true })));
    }
    const recoveredUids = new Set(recoveredMessages.map((message) => message.uid));
    this.#messages.deleteByIds(states.filter((state) => recoveredUids.has(state.uid)).map((state) => state.id));
    return this.#store(folder, recoveredMessages);
  }

  /** 支持 CONDSTORE 时只取变化的标记；否则一次取回整个窗口的标记 */
  async #readServerWindow(
    client: ImapFlow,
    folder: FolderRecord,
    snapshot: MailboxSnapshot,
    oldestSyncedUid: number,
  ): Promise<{ serverUids: Set<number>; changedFlags: Map<number, MessageFlags> }> {
    if (snapshot.messageCount === 0) {
      return { serverUids: new Set(), changedFlags: new Map() };
    }
    const windowRange = `${oldestSyncedUid}:*`;
    const toFlagMap = (fetchedMessages: FetchMessageObject[]): Map<number, MessageFlags> =>
      new Map(fetchedMessages.map((message) => [message.uid, toMessageFlags(message.flags)]));
    // “*” 总会匹配最后一封，窗口内邮件全被删除时可能返回窗口之外的 UID
    const isInsideWindow = (uid: number): boolean => uid >= oldestSyncedUid;

    if (snapshot.highestModseq === null || folder.highestModseq === null) {
      const changedFlags = toFlagMap(await client.fetchAll(windowRange, { uid: true, flags: true }, { uid: true }));
      return { serverUids: new Set([...changedFlags.keys()].filter(isInsideWindow)), changedFlags };
    }
    const serverUids = new Set((await searchUids(client, { uid: windowRange })).filter(isInsideWindow));
    const previousModseq = BigInt(folder.highestModseq);
    const changedFlags =
      snapshot.highestModseq === previousModseq
        ? new Map<number, MessageFlags>()
        : toFlagMap(
            await client.fetchAll(windowRange, { uid: true, flags: true }, { uid: true, changedSince: previousModseq }),
          );
    return { serverUids, changedFlags };
  }

  /** 未读数以服务器为准，再叠加尚未同步出去的本地操作，避免角标来回跳动 */
  async #countMessages(
    client: ImapFlow,
    folder: FolderRecord,
    snapshot: MailboxSnapshot,
  ): Promise<{ totalCount: number; unreadCount: number }> {
    const serverUnreadUids = snapshot.messageCount > 0 ? await searchUids(client, { seen: false }) : [];
    const pendingChanges = new PendingFlagChanges();
    pendingChanges.collect(this.#operations.listByAccount(folder.accountId), folder.id);
    const unreadUids = new Set(serverUnreadUids.filter((uid) => !pendingChanges.isMarkedRead(uid)));
    let hiddenCount = 0;
    for (const state of this.#messages.listCachedStates(folder.id, 1)) {
      if (state.isHidden) {
        hiddenCount += 1;
        unreadUids.delete(state.uid);
      } else if (pendingChanges.has(state.uid)) {
        if (state.isRead) {
          unreadUids.delete(state.uid);
        } else {
          unreadUids.add(state.uid);
        }
      }
    }
    return { totalCount: Math.max(0, snapshot.messageCount - hiddenCount), unreadCount: unreadUids.size };
  }

  async #fetchAndStore(
    client: ImapFlow,
    folder: FolderRecord,
    uids: number[],
    onBatchStored: () => void,
  ): Promise<number[]> {
    const insertedIds: number[] = [];
    for (const batchUids of chunk(uids, headerBatchSize)) {
      const fetchedMessages = await fetchHeaders(client, batchUids, true);
      insertedIds.push(...this.#store(folder, fetchedMessages));
      onBatchStored();
    }
    return insertedIds;
  }

  #store(folder: FolderRecord, fetchedMessages: FetchMessageObject[]): number[] {
    return this.#messages.insertHeaders(folder.accountId, folder.id, fetchedMessages.map(toMessageHeader));
  }
}

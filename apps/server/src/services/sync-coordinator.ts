import type { FolderRole } from '@volant/shared/contracts';
import type { ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { ContactRepository } from '../database/repositories/contact-repository.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { AccountSession } from '../mail/imap/account-session.ts';
import { readFolderDescriptors } from '../mail/imap/folder-role-resolver.ts';
import type { FolderSynchronizer } from '../mail/imap/folder-synchronizer.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import type { MessageRecord } from '../models/message-record.ts';
import { AppError } from '../utils/app-error.ts';
import { Debouncer, KeyedMutex } from '../utils/async-control.ts';
import type { Logger } from '../utils/logger.ts';
import type { AccountStatusService } from './account-status-service.ts';
import type { CredentialService } from './credential-service.ts';
import type { MessageContentService } from './message-content-service.ts';
import { toMessageSummaryDto } from './message-dto.ts';

/** 这些文件夹始终保持同步；其余文件夹在用户首次打开后才加入，避免为几十个标签白白消耗流量 */
const ALWAYS_SYNCED_ROLES: ReadonlySet<FolderRole | null> = new Set(['sent', 'drafts']);
const MAX_POLLED_FOLDERS = 40;
const MAX_NOTIFIED_MESSAGES = 20;
const RESUME_CHECK_INTERVAL_MS = 30_000;

interface AccountRuntime {
  session: AccountSession;
  pollTimer: NodeJS.Timeout;
  inboxDebouncer: Debouncer;
  isPolling: boolean;
  /** 断线或休眠期间到达、重连时才补收的邮件，等连接就绪后再提醒 */
  missedMessages: MessageRecord[];
}

interface SyncCoordinatorDependencies {
  accounts: AccountRepository;
  folders: FolderRepository;
  messages: MessageRepository;
  contacts: ContactRepository;
  synchronizer: FolderSynchronizer;
  contentService: MessageContentService;
  credentialService: CredentialService;
  statusService: AccountStatusService;
  events: EventBus;
  logger: Logger;
}

/** 所有账户的同步调度中心，也是业务层访问 IMAP 连接的唯一入口 */
export class SyncCoordinator {
  readonly #dependencies: SyncCoordinatorDependencies;
  readonly #runtimes = new Map<string, AccountRuntime>();
  /** 同一文件夹的同步与用户操作互斥，防止把操作前的旧状态写回本地 */
  readonly #folderMutex = new KeyedMutex<number>();
  #resumeTimer: NodeJS.Timeout | null = null;

  constructor(dependencies: SyncCoordinatorDependencies) {
    this.#dependencies = dependencies;
  }

  // ---------- 生命周期 ----------

  startAll(): void {
    for (const account of this.#dependencies.accounts.list()) {
      this.start(account.id);
    }
    this.#watchSystemResume();
  }

  start(accountId: string): void {
    if (this.#runtimes.has(accountId)) {
      return;
    }
    const logger = this.#dependencies.logger.child({ accountId });
    const session = new AccountSession(
      {
        resolveConnection: () => this.#dependencies.credentialService.resolveImapConnection(this.#requireAccount(accountId)),
        onConnected: (client) => this.#handleConnected(accountId, client),
        onReady: (client) => this.#handleReady(accountId, client),
        onInboxActivity: () => this.#runtimes.get(accountId)?.inboxDebouncer.trigger(),
        onStatusChange: (status, failure) => this.#dependencies.statusService.update(accountId, status, failure),
      },
      logger,
    );
    const pollTimer = setInterval(() => void this.#poll(accountId), MAIL_POLICY.sync.pollIntervalMs);
    pollTimer.unref();
    this.#runtimes.set(accountId, {
      session,
      pollTimer,
      inboxDebouncer: new Debouncer(MAIL_POLICY.sync.changeDebounceMs, () => void this.#refreshInbox(accountId)),
      isPolling: false,
      missedMessages: [],
    });
    session.start();
  }

  async stop(accountId: string): Promise<void> {
    const runtime = this.#runtimes.get(accountId);
    if (!runtime) {
      return;
    }
    this.#runtimes.delete(accountId);
    clearInterval(runtime.pollTimer);
    runtime.inboxDebouncer.cancel();
    await runtime.session.stop();
  }

  async restart(accountId: string): Promise<void> {
    await this.stop(accountId);
    this.start(accountId);
  }

  async stopAll(): Promise<void> {
    if (this.#resumeTimer) {
      clearInterval(this.#resumeTimer);
    }
    await Promise.all([...this.#runtimes.keys()].map((accountId) => this.stop(accountId)));
  }

  // ---------- 供业务层调用 ----------

  /** 用户点击“立即同步”：离线时马上重连，在线时检查全部文件夹 */
  synchronizeNow(accountId: string): void {
    const { session } = this.#requireRuntime(accountId);
    if (session.primary) {
      void this.#poll(accountId);
    } else {
      session.reconnectNow();
      session.start();
    }
  }

  /** 用户打开某个视图时刷新相关文件夹；多账户中个别失败不影响其他账户 */
  async refreshFolders(folders: FolderRecord[]): Promise<void> {
    const results = await Promise.allSettled(folders.map((folder) => this.#refreshFolder(folder)));
    this.#throwIfAllFailed(results);
  }

  async loadOlder(folders: FolderRecord[]): Promise<void> {
    const results = await Promise.allSettled(
      folders.map(async (folder) => {
        await this.runExclusively(folder.id, () =>
          this.runInteractive(folder.accountId, async (client) => {
            const current = this.#dependencies.folders.findById(folder.id);
            return current ? this.#dependencies.synchronizer.loadOlder(client, current) : 0;
          }),
        );
        this.#publishFolderChange(folder);
        this.#fillContentInBackground(folder);
      }),
    );
    this.#throwIfAllFailed(results);
  }

  runInteractive<TResult>(accountId: string, task: (client: ImapFlow) => Promise<TResult>): Promise<TResult> {
    return this.#requireRuntime(accountId).session.runInteractive(task);
  }

  runExclusively<TResult>(folderId: number, task: () => Promise<TResult>): Promise<TResult> {
    return this.#folderMutex.runExclusive(folderId, task);
  }

  /** 大附件使用独立连接，下载期间仍可正常阅读其他邮件；调用方负责关闭 */
  openTransientClient(accountId: string): Promise<ImapFlow> {
    return this.#requireRuntime(accountId).session.openClient('transient');
  }

  /** 网页端新建、改名或删除的文件夹由此同步过来；结构没有变化时不惊动界面 */
  async refreshFolderTree(accountId: string, client: ImapFlow): Promise<void> {
    if (this.#dependencies.folders.replaceTree(accountId, await readFolderDescriptors(client))) {
      this.#dependencies.events.publish({ type: 'folders.changed', accountId });
    }
  }

  // ---------- 同步流程 ----------

  async #handleConnected(accountId: string, client: ImapFlow): Promise<void> {
    await this.refreshFolderTree(accountId, client);
    const inbox = this.#dependencies.folders.findByRole(accountId, 'inbox');
    if (inbox) {
      const receivedMessages = await this.#synchronizeFolder(client, inbox);
      this.#runtimes.get(accountId)?.missedMessages.push(...receivedMessages);
    }
    this.#dependencies.accounts.touchSyncedAt(accountId, Date.now());
  }

  async #handleReady(accountId: string, client: ImapFlow): Promise<void> {
    const inbox = this.#dependencies.folders.findByRole(accountId, 'inbox');
    if (inbox) {
      await this.#announceReceived(client, inbox, this.#runtimes.get(accountId)?.missedMessages.splice(0) ?? []);
      await this.#dependencies.contentService.prefetchBodies(client, inbox);
    }
    await this.#poll(accountId, { isTreeFresh: true });
  }

  /** 先更新文件夹结构，再依次检查其他文件夹，最后回到收件箱，让服务器继续推送新邮件 */
  async #poll(accountId: string, { isTreeFresh = false } = {}): Promise<void> {
    const runtime = this.#runtimes.get(accountId);
    const client = runtime?.session.primary;
    if (!runtime || !client || runtime.isPolling) {
      return;
    }
    runtime.isPolling = true;
    try {
      if (!isTreeFresh) {
        await this.refreshFolderTree(accountId, client);
      }
      for (const folder of this.#listPolledFolders(accountId)) {
        await this.#refreshIfChanged(client, folder);
      }
      await this.#refreshInbox(accountId);
      this.#dependencies.accounts.touchSyncedAt(accountId, Date.now());
      this.#dependencies.statusService.publish(accountId);
    } catch (error) {
      this.#dependencies.logger.warn({ err: error, accountId }, '轮询未完成');
    } finally {
      runtime.isPolling = false;
    }
  }

  #listPolledFolders(accountId: string): FolderRecord[] {
    return this.#dependencies.folders
      .listByAccount(accountId)
      .filter((folder) => folder.isSelectable && folder.role !== 'inbox')
      .sort((left, right) => Number(right.role !== null) - Number(left.role !== null))
      .slice(0, MAX_POLLED_FOLDERS);
  }

  async #refreshIfChanged(client: ImapFlow, folder: FolderRecord): Promise<void> {
    const status = await client.status(folder.path, { messages: true, unseen: true, uidNext: true });
    if (!status) {
      return;
    }
    const counts = {
      totalCount: status.messages ?? folder.totalCount,
      unreadCount: status.unseen ?? folder.unreadCount,
    };
    const hasChanges =
      counts.totalCount !== folder.totalCount ||
      counts.unreadCount !== folder.unreadCount ||
      // 没有旧值可比时只看数量，否则会在每次轮询时都误判为有变化
      (status.uidNext !== undefined && folder.uidNext !== null && status.uidNext !== folder.uidNext);
    const isTracked = folder.lastSyncedAt !== null || ALWAYS_SYNCED_ROLES.has(folder.role);
    if (isTracked && (hasChanges || folder.lastSyncedAt === null)) {
      await this.#synchronizeFolder(client, folder);
      await this.#dependencies.contentService.fillSnippets(client, folder);
      await this.#dependencies.contentService.prefetchBodies(client, folder);
      return;
    }
    if (hasChanges) {
      this.#dependencies.folders.updateCounts(folder.id, counts);
      this.#dependencies.events.publish({ type: 'folders.changed', accountId: folder.accountId });
    }
  }

  async #refreshInbox(accountId: string): Promise<void> {
    const client = this.#runtimes.get(accountId)?.session.primary;
    const inbox = this.#dependencies.folders.findByRole(accountId, 'inbox');
    if (!client || !inbox) {
      return;
    }
    try {
      await this.#announceReceived(client, inbox, await this.#synchronizeFolder(client, inbox));
      await this.#dependencies.contentService.prefetchBodies(client, inbox);
    } catch (error) {
      this.#dependencies.logger.warn({ err: error, accountId }, '收件箱刷新失败');
    }
  }

  async #refreshFolder(folder: FolderRecord): Promise<void> {
    if (folder.role === 'inbox' && this.#runtimes.get(folder.accountId)?.session.primary) {
      await this.#refreshInbox(folder.accountId);
      return;
    }
    await this.runInteractive(folder.accountId, (client) => this.#synchronizeFolder(client, folder));
    this.#fillContentInBackground(folder);
  }

  /** 返回本次新到的邮件；首次同步不算新邮件，否则刚添加账户就会弹出几百条通知 */
  #synchronizeFolder(client: ImapFlow, folder: FolderRecord): Promise<MessageRecord[]> {
    const { folders, messages, synchronizer } = this.#dependencies;
    return this.#folderMutex.runExclusive(folder.id, async () => {
      const current = folders.findById(folder.id);
      if (!current) {
        return [];
      }
      const outcome = await synchronizer.synchronize(client, current, () => this.#publishFolderChange(current));
      if (outcome.hasChanges) {
        this.#publishFolderChange(current);
      }
      const insertedMessages = messages.findByIds(outcome.insertedIds);
      this.#recordContacts(current, insertedMessages);
      return outcome.isInitialSync ? [] : insertedMessages;
    });
  }

  #fillContentInBackground(folder: FolderRecord): void {
    const { contentService, logger } = this.#dependencies;
    void this.runInteractive(folder.accountId, async (client) => {
      await contentService.fillSnippets(client, folder);
      await contentService.prefetchBodies(client, folder);
    }).catch((error: unknown) => logger.warn({ err: error, folderId: folder.id }, '正文预取未完成'));
  }

  #recordContacts(folder: FolderRecord, insertedMessages: MessageRecord[]): void {
    const { accounts, contacts } = this.#dependencies;
    if (folder.role !== 'inbox' && folder.role !== 'sent') {
      return;
    }
    const ownAddresses = new Set(accounts.list().map((account) => account.email.toLowerCase()));
    const isOther = (address: { address: string }): boolean => !ownAddresses.has(address.address.toLowerCase());
    for (const message of insertedMessages) {
      if (folder.role === 'sent') {
        contacts.record([...message.to, ...message.cc].filter(isOther), 'sent', message.receivedAt);
      } else if (message.from) {
        contacts.record([message.from].filter(isOther), 'received', message.receivedAt);
      }
    }
  }

  /** 预览只是锦上添花，取不到也要照常提醒新邮件 */
  async #announceReceived(client: ImapFlow, inbox: FolderRecord, receivedMessages: MessageRecord[]): Promise<void> {
    const { contentService, logger } = this.#dependencies;
    await contentService.fillSnippets(client, inbox).catch((error: unknown) => {
      logger.warn({ err: error, accountId: inbox.accountId }, '邮件预览提取失败');
    });
    this.#notifyReceived(inbox.accountId, receivedMessages);
  }

  #notifyReceived(accountId: string, receivedMessages: MessageRecord[]): void {
    const notifySince = Date.now() - MAIL_POLICY.sync.notifyWindowMs;
    const unreadIds = receivedMessages
      .filter((message) => !message.isRead && message.receivedAt >= notifySince)
      .map((message) => message.id);
    if (unreadIds.length === 0) {
      return;
    }
    // 重新读取一次，此时摘要已经补齐，通知里能看到正文开头
    const latestMessages = this.#dependencies.messages
      .findByIds(unreadIds)
      .sort((left, right) => right.receivedAt - left.receivedAt)
      .slice(0, MAX_NOTIFIED_MESSAGES);
    this.#dependencies.events.publish({
      type: 'messages.received',
      accountId,
      receivedCount: unreadIds.length,
      messages: latestMessages.map(toMessageSummaryDto),
    });
  }

  #publishFolderChange(folder: FolderRecord): void {
    this.#dependencies.events.publish({ type: 'messages.changed', accountId: folder.accountId, folderId: folder.id });
    this.#dependencies.events.publish({ type: 'folders.changed', accountId: folder.accountId });
  }

  /** 定时器出现明显跳变说明系统刚从睡眠恢复，旧连接多半已失效但不会报错，主动重建最可靠 */
  #watchSystemResume(): void {
    let lastTickAt = Date.now();
    this.#resumeTimer = setInterval(() => {
      const elapsedMs = Date.now() - lastTickAt;
      lastTickAt = Date.now();
      if (elapsedMs > RESUME_CHECK_INTERVAL_MS * 3) {
        this.#dependencies.logger.info({ elapsedMs }, '检测到系统从睡眠恢复，重建全部连接');
        for (const { session } of this.#runtimes.values()) {
          session.renewConnection();
        }
      }
    }, RESUME_CHECK_INTERVAL_MS);
    this.#resumeTimer.unref();
  }

  #throwIfAllFailed(results: Array<PromiseSettledResult<unknown>>): void {
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length > 0 && failures.length === results.length) {
      throw failures[0]?.reason;
    }
  }

  #requireRuntime(accountId: string): AccountRuntime {
    const runtime = this.#runtimes.get(accountId);
    if (!runtime) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    return runtime;
  }

  #requireAccount(accountId: string): NonNullable<ReturnType<AccountRepository['findById']>> {
    const account = this.#dependencies.accounts.findById(accountId);
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    return account;
  }
}

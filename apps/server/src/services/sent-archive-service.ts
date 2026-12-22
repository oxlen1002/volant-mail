import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { fetchTolerantly, listSequences } from '../mail/imap/tolerant-fetch.ts';
import type { ComposedMail } from '../mail/outgoing/mime-composer.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import { DATA_LAYOUT } from '../storage/data-layout.ts';
import type { Logger } from '../utils/logger.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

const DEFAULT_SENT_FOLDER = 'Sent';

interface SentArchiveServiceDependencies {
  folders: FolderRepository;
  coordinator: SyncCoordinator;
  events: EventBus;
  logger: Logger;
  dataDir: string;
  /** 发信后等待服务器自动存档的检查间隔，依次执行 */
  checkDelaysMs: readonly number[];
}

/** 文件名即 Message-ID，不需要额外的索引就能恢复 */
function toFileName(messageIdHeader: string): string {
  return `${Buffer.from(messageIdHeader).toString('base64url')}.eml`;
}

function toMessageId(fileName: string): string {
  return Buffer.from(path.parse(fileName).name, 'base64url').toString('utf8');
}

/**
 * 保证每封寄出的邮件都会出现在“已发送”，且只出现一次。
 * SMTP 只负责投递；是否自动存档因服务商和用户设置而异，因此先等服务器自己存，没有才补写。
 * 副本先落盘再上传，此时断网或关闭程序也不会丢失发送记录。
 */
export class SentArchiveService {
  readonly #folders: FolderRepository;
  readonly #coordinator: SyncCoordinator;
  readonly #logger: Logger;
  readonly #pendingDirectory: string;
  readonly #checkDelaysMs: readonly number[];
  readonly #activeTasks = new Map<string, Promise<void>>();

  constructor(dependencies: SentArchiveServiceDependencies) {
    this.#folders = dependencies.folders;
    this.#coordinator = dependencies.coordinator;
    this.#logger = dependencies.logger;
    this.#pendingDirectory = path.join(dependencies.dataDir, DATA_LAYOUT.pendingSentCopyDirectory);
    this.#checkDelaysMs = dependencies.checkDelaysMs;
    dependencies.events.subscribe((event) => {
      if (event.type === 'account.updated' && event.account.status === 'online') {
        void this.#resume(event.account.id);
      } else if (event.type === 'account.removed') {
        void rm(this.#resolveDirectory(event.accountId), { recursive: true, force: true });
      }
    });
  }

  /** 服务商会自动存档时只需刷新列表 */
  async archive(accountId: string, mail: ComposedMail, isSavedByServer: boolean): Promise<void> {
    if (isSavedByServer) {
      this.#track(`${accountId}:refresh`, async () => {
        await delay(this.#checkDelaysMs[0] ?? 0);
        await this.#refreshSentFolder(accountId);
      });
      return;
    }
    const filePath = path.join(this.#resolveDirectory(accountId), toFileName(mail.messageIdHeader));
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, mail.archiveCopy, { mode: 0o600 });
    this.#track(filePath, () => this.#storeCopy(accountId, filePath, this.#checkDelaysMs));
  }

  async flush(): Promise<void> {
    await Promise.all(this.#activeTasks.values());
  }

  async #resume(accountId: string): Promise<void> {
    const directory = this.#resolveDirectory(accountId);
    const fileNames = await readdir(directory).catch(() => []);
    for (const fileName of fileNames) {
      const filePath = path.join(directory, fileName);
      this.#track(filePath, () => this.#storeCopy(accountId, filePath, [0]));
    }
  }

  /** 同一副本同一时刻只处理一次，避免重连事件引发重复写入 */
  #track(key: string, task: () => Promise<void>): void {
    if (this.#activeTasks.has(key)) {
      return;
    }
    const activeTask = task()
      .catch((error: unknown) => this.#logger.warn({ err: error }, '“已发送”副本暂未保存，恢复连接后会重试'))
      .finally(() => this.#activeTasks.delete(key));
    this.#activeTasks.set(key, activeTask);
  }

  async #storeCopy(accountId: string, filePath: string, checkDelaysMs: readonly number[]): Promise<void> {
    const messageIdHeader = toMessageId(path.basename(filePath));
    const sentFolder = await this.#ensureSentFolder(accountId);
    let isStored = false;
    for (const checkDelayMs of checkDelaysMs) {
      await delay(checkDelayMs);
      isStored = await this.#coordinator.runInteractive(accountId, (client) =>
        this.#hasCopy(client, sentFolder.path, messageIdHeader),
      );
      if (isStored) {
        break;
      }
    }
    if (!isStored) {
      const content = await readFile(filePath);
      await this.#coordinator.runInteractive(accountId, async (client) => {
        // 上一次写入可能已成功但响应丢失，重试前必须再确认一次
        if (!(await this.#hasCopy(client, sentFolder.path, messageIdHeader))) {
          await client.append(sentFolder.path, content, ['\\Seen'], new Date());
        }
      });
    }
    await rm(filePath, { force: true });
    await this.#refreshSentFolder(accountId);
  }

  /** 逐封比对最近的信头；按 Message-ID 搜索在 QQ 等服务器上并不可靠 */
  async #hasCopy(client: ImapFlow, folderPath: string, messageIdHeader: string): Promise<boolean> {
    const lock = await client.getMailboxLock(folderPath);
    try {
      const mailbox = await client.mailboxOpen(folderPath);
      if (mailbox.exists === 0) {
        return false;
      }
      const firstSequence = Math.max(1, mailbox.exists - MAIL_POLICY.delivery.sentCopyLookback + 1);
      const recentSequences = listSequences(firstSequence, mailbox.exists);
      const recentMessages = await fetchTolerantly(client, recentSequences, { uid: true, envelope: true }, { byUid: false });
      return recentMessages.some((message) => message.envelope?.messageId === messageIdHeader);
    } finally {
      lock.release();
    }
  }

  async #ensureSentFolder(accountId: string): Promise<FolderRecord> {
    const existingFolder = this.#folders.findByRole(accountId, 'sent');
    if (existingFolder) {
      return existingFolder;
    }
    await this.#coordinator.runInteractive(accountId, async (client) => {
      await client.mailboxCreate(DEFAULT_SENT_FOLDER);
      await this.#coordinator.refreshFolderTree(accountId, client);
    });
    const createdFolder = this.#folders.findByRole(accountId, 'sent');
    if (!createdFolder) {
      throw new Error('服务器没有“已发送”文件夹，且无法创建');
    }
    return createdFolder;
  }

  async #refreshSentFolder(accountId: string): Promise<void> {
    const sentFolder = this.#folders.findByRole(accountId, 'sent');
    if (sentFolder) {
      await this.#coordinator.refreshFolders([sentFolder]);
    }
  }

  #resolveDirectory(accountId: string): string {
    return path.join(this.#pendingDirectory, accountId);
  }
}

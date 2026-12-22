import type {
  ListMessagesQuery,
  MessageDetailDto,
  MessagePageDto,
  MessageSummaryDto,
  MessageView,
  MoveMessagesBody,
  OperationReceiptDto,
  UpdateFlagsBody,
} from '@volant/shared/contracts';
import type { ContactRepository } from '../database/repositories/contact-repository.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { MessageListCriteria, MessageRepository } from '../database/repositories/message-repository.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import type { MessageBody, MessageRecord } from '../models/message-record.ts';
import { AppError } from '../utils/app-error.ts';
import { KeyedMutex } from '../utils/async-control.ts';
import { parseSearchQuery } from '../utils/search-text.ts';
import type { FolderService } from './folder-service.ts';
import type { MessageContentService } from './message-content-service.ts';
import { toMessageDetailDto, toMessageSummaryDto } from './message-dto.ts';
import type { OperationService } from './operation-service.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

const DEFAULT_PAGE_SIZE = 50;
const CURSOR_PATTERN = /^(\d{1,16})-(\d{1,16})$/;

interface MessageServiceDependencies {
  messages: MessageRepository;
  folders: FolderRepository;
  contacts: ContactRepository;
  folderService: FolderService;
  contentService: MessageContentService;
  operationService: OperationService;
  coordinator: SyncCoordinator;
}

/** 游标同时包含时间与编号：同一秒到达的多封邮件也不会在翻页时重复或遗漏 */
function encodeCursor(message: MessageRecord): string {
  return `${message.receivedAt}-${message.id}`;
}

function decodeCursor(cursor: string | undefined): MessageListCriteria['cursor'] {
  if (!cursor) {
    return null;
  }
  const [, receivedAt, id] = CURSOR_PATTERN.exec(cursor) ?? [];
  if (!receivedAt || !id) {
    throw new AppError('VALIDATION_FAILED', { detail: '分页游标无效' });
  }
  return { receivedAt: Number(receivedAt), id: Number(id) };
}

export class MessageService {
  readonly #dependencies: MessageServiceDependencies;
  /** 同一封邮件的正文只抓取一次，连续点击或与后台预取相遇时后来者直接用缓存 */
  readonly #bodyMutex = new KeyedMutex<number>();

  constructor(dependencies: MessageServiceDependencies) {
    this.#dependencies = dependencies;
  }

  // ---------- 读取 ----------

  list(query: ListMessagesQuery): MessagePageDto {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const search = query.search?.trim() ? parseSearchQuery(query.search) : null;
    // 多取一条用来判断是否还有下一页，省去一次 COUNT
    const messages = this.#dependencies.messages.listPage({
      ...this.#toCriteria(query),
      filter: query.filter ?? 'all',
      search,
      cursor: decodeCursor(query.cursor),
      limit: limit + 1,
    });
    const page = messages.slice(0, limit);
    const lastMessage = page.at(-1);
    const hasNextPage = messages.length > limit;
    return {
      items: page.map(toMessageSummaryDto),
      nextCursor: hasNextPage && lastMessage ? encodeCursor(lastMessage) : null,
      hasOlderOnServer:
        !hasNextPage && !search && this.#dependencies.folderService.resolveView(query).some((folder) => folder.hasOlder),
    };
  }

  async getDetail(messageId: number): Promise<MessageDetailDto> {
    const message = this.#requireMessage(messageId);
    const body = await this.loadBody(message);
    const { messages, contacts } = this.#dependencies;
    const isSenderTrusted = message.from ? contacts.isTrustedSender(message.from.address) : false;
    // 抓取正文时可能修正附件的展示方式，因此重新读取一次
    return toMessageDetailDto(messages.findById(messageId) ?? message, body, messages.listAttachments(messageId), isSenderTrusted);
  }

  getThread(messageId: number): MessageSummaryDto[] {
    return this.#dependencies.messages.listThread(this.#requireMessage(messageId)).map(toMessageSummaryDto);
  }

  loadBody(message: MessageRecord): Promise<MessageBody> {
    const { messages, folders, contentService, coordinator } = this.#dependencies;
    return this.#bodyMutex.runExclusive(message.id, async () => {
      const cachedBody = messages.findBody(message.id);
      if (cachedBody) {
        return cachedBody;
      }
      const folder = folders.findById(message.folderId);
      if (!folder) {
        throw new AppError('FOLDER_NOT_FOUND');
      }
      return coordinator.runInteractive(message.accountId, (client) =>
        contentService.fetchBody(client, folder.path, message),
      );
    });
  }

  // ---------- 与服务器同步 ----------

  async refresh(view: MessageView): Promise<void> {
    await this.#dependencies.coordinator.refreshFolders(this.#dependencies.folderService.resolveView(view));
  }

  async loadOlder(view: MessageView): Promise<void> {
    const folders = this.#dependencies.folderService.resolveView(view).filter((folder) => folder.hasOlder);
    await this.#dependencies.coordinator.loadOlder(folders);
  }

  // ---------- 操作 ----------

  updateFlags({ messageIds, isRead, isStarred }: UpdateFlagsBody): void {
    this.#dependencies.operationService.updateFlags(this.#dependencies.messages.findByIds(messageIds), { isRead, isStarred });
  }

  markAllRead(view: MessageView): void {
    this.#dependencies.operationService.markAllRead(this.#dependencies.folderService.resolveUnreadFolders(view));
  }

  async move({ messageIds, target }: MoveMessagesBody): Promise<OperationReceiptDto> {
    const messages = this.#dependencies.messages.findByIds(messageIds);
    const accountIds = [...new Set(messages.map((message) => message.accountId))];
    const targetByAccount = new Map<string, FolderRecord>();
    if (target.kind === 'folder') {
      const folder = this.#dependencies.folders.findById(target.folderId);
      if (!folder) {
        throw new AppError('FOLDER_NOT_FOUND');
      }
      if (accountIds.some((accountId) => accountId !== folder.accountId)) {
        throw new AppError('VALIDATION_FAILED', { message: '不能把邮件移动到另一个账户的文件夹' });
      }
      targetByAccount.set(folder.accountId, folder);
    } else {
      for (const accountId of accountIds) {
        targetByAccount.set(accountId, await this.#dependencies.folderService.ensureRoleFolder(accountId, target.role));
      }
    }
    return this.#dependencies.operationService.move(messages, targetByAccount);
  }

  deletePermanently(messageIds: number[]): OperationReceiptDto {
    return this.#dependencies.operationService.deletePermanently(this.#dependencies.messages.findByIds(messageIds));
  }

  // ---------- 内部 ----------

  #toCriteria(view: MessageView): Pick<MessageListCriteria, 'scope' | 'folderId' | 'accountId'> {
    if (view.scope === 'folder' && view.folderId === undefined) {
      throw new AppError('VALIDATION_FAILED', { detail: '查看文件夹时必须指定 folderId' });
    }
    return { scope: view.scope, folderId: view.folderId ?? null, accountId: view.accountId ?? null };
  }

  #requireMessage(messageId: number): MessageRecord {
    const message = this.#dependencies.messages.findById(messageId);
    if (!message) {
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    return message;
  }
}

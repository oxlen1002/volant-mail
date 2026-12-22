import type { ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { loadBody, loadSnippets, toSearchableText } from '../mail/imap/message-content-loader.ts';
import { createSnippet } from '../mail/text/snippet.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import type { MessageBody, MessageRecord } from '../models/message-record.ts';
import { AppError } from '../utils/app-error.ts';

interface MessageContentServiceDependencies {
  messages: MessageRepository;
  events: EventBus;
}

/** 摘要与正文的抓取、缓存和索引 */
export class MessageContentService {
  readonly #messages: MessageRepository;
  readonly #events: EventBus;

  constructor(dependencies: MessageContentServiceDependencies) {
    this.#messages = dependencies.messages;
    this.#events = dependencies.events;
  }

  async fillSnippets(client: ImapFlow, folder: FolderRecord): Promise<void> {
    for (;;) {
      const batch = this.#messages.listWithoutSnippet(folder.id, MAIL_POLICY.sync.snippetBatchSize);
      if (batch.length === 0) {
        return;
      }
      const snippets = await this.#withFolder(client, folder.path, () => loadSnippets(client, batch));
      for (const [messageId, snippet] of snippets) {
        // 空摘要也要落库，否则下次会反复抓取同一封没有正文的邮件
        this.#messages.setSnippet(messageId, snippet);
      }
      this.#events.publish({ type: 'messages.changed', accountId: folder.accountId, folderId: folder.id });
    }
  }

  /** 预取最近邮件的正文：打开即读，断网时也能看，并纳入全文搜索 */
  async prefetchBodies(client: ImapFlow, folder: FolderRecord): Promise<void> {
    const candidates = this.#messages.listBodyPrefetchCandidates(folder.id, {
      count: MAIL_POLICY.sync.bodyPrefetchCount,
      maxBytes: MAIL_POLICY.sync.bodyPrefetchMaxBytes,
    });
    for (const message of candidates) {
      const body = await this.#withFolder(client, folder.path, () => loadBody(client, message)).catch((error: unknown) => {
        if (!client.usable) {
          throw error;
        }
        // 服务器读不出的那一封留到用户点开时再提示，不影响其余邮件
        return null;
      });
      if (body) {
        this.#storeBody(message, body);
      }
    }
    this.#messages.pruneBodies(MAIL_POLICY.cache.maxStoredBodies);
  }

  async fetchBody(client: ImapFlow, folderPath: string, message: MessageRecord): Promise<MessageBody> {
    const body = await this.#withFolder(client, folderPath, () => loadBody(client, message));
    if (!body) {
      this.#messages.deleteByIds([message.id]);
      this.#events.publish({ type: 'messages.changed', accountId: message.accountId, folderId: message.folderId });
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    this.#storeBody(message, body);
    return body;
  }

  #storeBody(message: MessageRecord, body: MessageBody): void {
    const searchableText = toSearchableText(body);
    this.#messages.saveBody(message, body, searchableText);
    if (!message.snippet) {
      // 开头全是样式的营销邮件，只抓前几十 KB 时提取不到文字，拿到完整正文后补上
      this.#messages.setSnippet(message.id, createSnippet(searchableText));
    }
    this.#exposeUnreferencedImages(message, body);
  }

  #exposeUnreferencedImages(message: MessageRecord, body: MessageBody): void {
    const html = body.html ?? '';
    const unreferencedIds = this.#messages
      .listAttachments(message.id)
      .filter(({ isInline, contentId }) => isInline && !(contentId && html.includes(contentId)))
      .map((attachment) => attachment.id);
    if (unreferencedIds.length > 0) {
      this.#messages.exposeAttachments(message.id, unreferencedIds);
    }
  }

  /** 每封邮件单独加锁，用户操作可以在后台预取的间隙插入 */
  async #withFolder<TResult>(client: ImapFlow, folderPath: string, task: () => Promise<TResult>): Promise<TResult> {
    const lock = await client.getMailboxLock(folderPath);
    try {
      return await task();
    } finally {
      lock.release();
    }
  }
}

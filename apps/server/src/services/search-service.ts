import type { RemoteSearchBody, RemoteSearchResultDto } from '@volant/shared/contracts';
import type { ImapFlow, SearchObject } from 'imapflow';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { FolderSynchronizer } from '../mail/imap/folder-synchronizer.ts';
import { searchUids } from '../mail/imap/uid-search.ts';
import { isConnectivityFailure, mapMailError } from '../mail/mail-error-mapper.ts';
import type { FolderRecord } from '../models/folder-record.ts';
import type { MessageRecord } from '../models/message-record.ts';
import type { Logger } from '../utils/logger.ts';
import { parseSearchQuery, type SearchCriteria } from '../utils/search-text.ts';
import type { FolderService } from './folder-service.ts';
import type { MessageContentService } from './message-content-service.ts';
import { toMessageSummaryDto } from './message-dto.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

const MAX_CUSTOM_FOLDERS = 10;

interface SearchServiceDependencies {
  folders: FolderRepository;
  messages: MessageRepository;
  folderService: FolderService;
  contentService: MessageContentService;
  synchronizer: FolderSynchronizer;
  coordinator: SyncCoordinator;
  logger: Logger;
}

function toConditions(criteria: SearchCriteria): SearchObject {
  return {
    ...(criteria.fromKeyword ? { from: criteria.fromKeyword } : {}),
    ...(criteria.toKeyword ? { to: criteria.toKeyword } : {}),
    ...(criteria.isRead === null ? {} : { seen: criteria.isRead }),
    ...(criteria.isStarred ? { flagged: true } : {}),
  };
}

/** 本地只缓存最近的邮件；更早的交给服务器检索，命中后补进本地 */
export class SearchService {
  readonly #dependencies: SearchServiceDependencies;

  constructor(dependencies: SearchServiceDependencies) {
    this.#dependencies = dependencies;
  }

  async searchRemotely(body: RemoteSearchBody): Promise<RemoteSearchResultDto> {
    const criteria = parseSearchQuery(body.search);
    const foldersByAccount = Map.groupBy(this.#selectFolders(body), (folder) => folder.accountId);
    const results = await Promise.allSettled(
      [...foldersByAccount].map(([accountId, folders]) => this.#searchAccount(accountId, folders, criteria)),
    );
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length > 0 && failures.length === results.length) {
      throw failures[0]?.reason;
    }
    const matches = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    return {
      items: matches
        .sort((left, right) => right.receivedAt - left.receivedAt || right.id - left.id)
        .slice(0, MAIL_POLICY.sync.remoteSearchLimit)
        .map(toMessageSummaryDto),
    };
  }

  #selectFolders(body: RemoteSearchBody): FolderRecord[] {
    if (body.scope !== 'all-mail') {
      return this.#dependencies.folderService.resolveView(body);
    }
    const candidates = this.#dependencies.folders
      .listAll()
      .filter((folder) => !body.accountId || folder.accountId === body.accountId);
    return [...Map.groupBy(candidates, (folder) => folder.accountId).values()].flatMap((folders) => {
      // Gmail 的“所有邮件”已包含一切，只搜它既完整又省流量
      const allMailFolder = folders.find((folder) => folder.role === 'all');
      if (allMailFolder) {
        return [allMailFolder];
      }
      const roleFolders = folders.filter((folder) => ['inbox', 'sent', 'archive'].includes(folder.role ?? ''));
      const customFolders = folders.filter((folder) => folder.role === null).slice(0, MAX_CUSTOM_FOLDERS);
      return [...roleFolders, ...customFolders];
    });
  }

  /** 同一账户的文件夹依次搜索，避免占用多条连接触发服务商限制 */
  async #searchAccount(accountId: string, folders: FolderRecord[], criteria: SearchCriteria): Promise<MessageRecord[]> {
    return this.#dependencies.coordinator.runInteractive(accountId, async (client) => {
      const matches: MessageRecord[] = [];
      for (const folder of folders) {
        try {
          matches.push(...(await this.#searchFolder(client, folder, criteria)));
        } catch (error) {
          const failure = mapMailError(error);
          if (isConnectivityFailure(failure)) {
            throw failure;
          }
          this.#dependencies.logger.warn({ folderId: folder.id, ...failure.toLogFields() }, '该文件夹不支持服务器搜索，已跳过');
        }
      }
      return matches;
    });
  }

  async #searchFolder(client: ImapFlow, folder: FolderRecord, criteria: SearchCriteria): Promise<MessageRecord[]> {
    const { synchronizer, messages, contentService } = this.#dependencies;
    const lock = await client.getMailboxLock(folder.path);
    let matchedUids: number[];
    try {
      matchedUids = await this.#findMatches(client, criteria);
    } finally {
      lock.release();
    }
    const recentUids = matchedUids.sort((left, right) => right - left).slice(0, MAIL_POLICY.sync.remoteSearchLimit);
    if (recentUids.length === 0) {
      return [];
    }
    const importedCount = await synchronizer.importMessages(client, folder, recentUids);
    if (importedCount > 0) {
      await contentService.fillSnippets(client, folder);
    }
    return messages.findByUids(folder.id, recentUids);
  }

  /** 部分服务器拒绝全文检索，此时退回到只搜主题与发件人 */
  async #findMatches(client: ImapFlow, criteria: SearchCriteria): Promise<number[]> {
    const conditions = toConditions(criteria);
    if (!criteria.plainText) {
      return searchUids(client, { all: true, ...conditions });
    }
    try {
      return await searchUids(client, { text: criteria.plainText, ...conditions });
    } catch (error) {
      if (!client.usable) {
        throw error;
      }
      const subjectMatches = await searchUids(client, { subject: criteria.plainText, ...conditions });
      const senderMatches = await searchUids(client, { from: criteria.plainText, ...conditions });
      return [...new Set([...subjectMatches, ...senderMatches])];
    }
  }
}

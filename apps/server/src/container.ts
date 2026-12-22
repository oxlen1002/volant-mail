import path from 'node:path';
import { LIMITS } from '@volant/shared/limits';
import { AiClientFactory } from './ai/ai-client-factory.ts';
import type { AppConfig } from './config/app-config.ts';
import { Database } from './database/database.ts';
import { AccountRepository } from './database/repositories/account-repository.ts';
import { AiConnectionRepository } from './database/repositories/ai-connection-repository.ts';
import { AiResultRepository } from './database/repositories/ai-result-repository.ts';
import { ContactRepository } from './database/repositories/contact-repository.ts';
import { DraftRepository } from './database/repositories/draft-repository.ts';
import { FolderRepository } from './database/repositories/folder-repository.ts';
import { MessageRepository } from './database/repositories/message-repository.ts';
import { OperationRepository } from './database/repositories/operation-repository.ts';
import { PreferenceRepository } from './database/repositories/preference-repository.ts';
import { EventBus } from './events/event-bus.ts';
import { ProviderDiscovery } from './mail/discovery/provider-discovery.ts';
import { FolderSynchronizer } from './mail/imap/folder-synchronizer.ts';
import { OAuthClient } from './mail/oauth/oauth-client.ts';
import { createOAuthPermissions } from './mail/oauth/oauth-permissions.ts';
import { CredentialVault } from './security/credential-vault.ts';
import type { MasterKey } from './security/master-key-store.ts';
import { DATA_LAYOUT } from './storage/data-layout.ts';
import { adoptLegacyDatabase } from './storage/legacy-installation.ts';
import { AccountService } from './services/account-service.ts';
import { AccountStatusService } from './services/account-status-service.ts';
import { AiConnectionService } from './services/ai-connection-service.ts';
import { AttachmentService } from './services/attachment-service.ts';
import { ContactService } from './services/contact-service.ts';
import { CredentialService } from './services/credential-service.ts';
import { DeliveryService } from './services/delivery-service.ts';
import { DesktopRequestService } from './services/desktop-request-service.ts';
import { DraftAttachmentStore } from './services/draft-attachment-store.ts';
import { DraftService } from './services/draft-service.ts';
import { FolderService } from './services/folder-service.ts';
import { MessageContentService } from './services/message-content-service.ts';
import { MessageService } from './services/message-service.ts';
import { OAuthService } from './services/oauth-service.ts';
import { OperationService } from './services/operation-service.ts';
import { OutgoingChannelService } from './services/outgoing-channel-service.ts';
import { PreferenceService } from './services/preference-service.ts';
import { SearchService } from './services/search-service.ts';
import { SentArchiveService } from './services/sent-archive-service.ts';
import { SummaryService } from './services/summary-service.ts';
import { SyncCoordinator } from './services/sync-coordinator.ts';
import { SystemService } from './services/system-service.ts';
import { TranslationService } from './services/translation-service.ts';
import type { Logger } from './utils/logger.ts';

const OAUTH_CALLBACK_PATH = '/oauth/callback';

interface ContainerOptions {
  config: AppConfig;
  logger: Logger;
  masterKey: MasterKey;
  /** 端口可能由系统分配，监听成功后才能确定 */
  getPort: () => number;
}

export type ServiceContainer = ReturnType<typeof createContainer>;

/** 组合根：全项目唯一创建服务实例的地方，依赖关系一目了然，测试时也从这里装配 */
export function createContainer({ config, logger, masterKey, getPort }: ContainerOptions) {
  const databasePath = adoptLegacyDatabase(path.join(config.dataDir, DATA_LAYOUT.databaseFile));
  const database = new Database(databasePath);
  const events = new EventBus();

  const accounts = new AccountRepository(database);
  const folders = new FolderRepository(database);
  const messages = new MessageRepository(database);
  const operations = new OperationRepository(database);
  const drafts = new DraftRepository(database);
  const contacts = new ContactRepository(database);
  const aiResults = new AiResultRepository(database);
  const preferences = new PreferenceService(new PreferenceRepository(database));

  const getOAuthRedirectUri = (host: string): string => `http://${host}:${getPort()}${OAUTH_CALLBACK_PATH}`;
  const oauthClient = new OAuthClient(createOAuthPermissions(config));
  const vault = new CredentialVault(masterKey.key);
  const credentialService = new CredentialService({ accounts, vault, oauthClient, preferences });
  const statusService = new AccountStatusService({ accounts, events });
  const channelService = new OutgoingChannelService({
    accounts,
    credentialService,
    statusService,
    graphSendUrl: config.microsoft.graphSendMailUrl,
    gmailSendUrl: config.google.gmailSendUrl,
  });

  const synchronizer = new FolderSynchronizer({ folders, messages, operations });
  const contentService = new MessageContentService({ messages, events });
  const coordinator = new SyncCoordinator({
    accounts,
    folders,
    messages,
    contacts,
    synchronizer,
    contentService,
    credentialService,
    statusService,
    events,
    logger,
  });

  const folderService = new FolderService({ accounts, folders, coordinator });
  const operationService = new OperationService({ database, operations, messages, folders, coordinator, events, logger });
  const messageService = new MessageService({
    messages,
    folders,
    contacts,
    folderService,
    contentService,
    operationService,
    coordinator,
  });
  const searchService = new SearchService({
    folders,
    messages,
    folderService,
    contentService,
    synchronizer,
    coordinator,
    logger,
  });
  const attachmentService = new AttachmentService({ messages, folders, coordinator });

  const draftService = new DraftService({
    accounts,
    drafts,
    messages,
    messageService,
    attachmentService,
    attachmentStore: new DraftAttachmentStore(config.dataDir),
    events,
    maxAttachmentBytes: LIMITS.attachmentTotalBytes,
  });
  const sentArchive = new SentArchiveService({
    folders,
    coordinator,
    events,
    logger,
    dataDir: config.dataDir,
    checkDelaysMs: config.sentCopyCheckDelaysMs,
  });
  const deliveryService = new DeliveryService({
    accounts,
    drafts,
    messages,
    draftService,
    channelService,
    operationService,
    sentArchive,
    preferences,
    events,
    logger,
  });

  const oauthService = new OAuthService({
    accounts,
    oauthClient,
    credentialService,
    channelService,
    preferences,
    coordinator,
    events,
    logger,
    getRedirectUri: getOAuthRedirectUri,
  });
  const accountService = new AccountService({
    accounts,
    folders,
    discovery: new ProviderDiscovery(),
    credentialService,
    oauthService,
    draftService,
    statusService,
    coordinator,
    events,
    logger,
  });

  const aiConnectionService = new AiConnectionService({
    connections: new AiConnectionRepository(database),
    vault,
    credentialService,
    clientFactory: new AiClientFactory(),
  });
  const summaryService = new SummaryService({ accounts, messages, results: aiResults, messageService, aiConnectionService });
  const translationService = new TranslationService({ messages, results: aiResults, aiConnectionService });

  const systemService = new SystemService({
    messages,
    aiResults,
    dataDir: config.dataDir,
    databasePath,
    keyStorage: masterKey.storage,
    hasDesktopHost: config.hasDesktopHost,
  });

  return {
    config,
    logger,
    database,
    events,
    preferences,
    accountService,
    aiConnectionService,
    attachmentService,
    channelService,
    contactService: new ContactService(contacts),
    coordinator,
    deliveryService,
    desktopRequests: new DesktopRequestService({ messages, events }),
    draftService,
    folderService,
    messageService,
    oauthService,
    operationService,
    searchService,
    sentArchive,
    summaryService,
    systemService,
    translationService,
  };
}

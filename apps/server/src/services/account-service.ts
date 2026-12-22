import { randomUUID } from 'node:crypto';
import type {
  AccountDto,
  CreateAccountBody,
  ProviderDiscoveryDto,
  ServerPair,
  SetupStep,
  SetupStepState,
  UpdateAccountBody,
} from '@volant/shared/contracts';
import { extractDomain, getProvider, type ProviderDefinition, type ServerEndpoint } from '@volant/shared/providers';
import type { ImapFlow } from 'imapflow';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import type { ProviderDiscovery } from '../mail/discovery/provider-discovery.ts';
import { readFolderDescriptors } from '../mail/imap/folder-role-resolver.ts';
import { closeImapClient, openImapClient } from '../mail/imap/imap-client-factory.ts';
import { isLoopbackHost, type MailAuthentication } from '../mail/mail-connection.ts';
import { explainBlockedSmtp, mapMailError } from '../mail/mail-error-mapper.ts';
import { connectSmtp } from '../mail/outgoing/smtp-connector.ts';
import type { AccountCredential, AccountRecord } from '../models/account-record.ts';
import type { FolderDescriptor } from '../models/folder-record.ts';
import { AppError } from '../utils/app-error.ts';
import type { Logger } from '../utils/logger.ts';
import type { AccountStatusService } from './account-status-service.ts';
import type { CredentialService } from './credential-service.ts';
import type { DraftService } from './draft-service.ts';
import type { OAuthService } from './oauth-service.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

interface AccountServiceDependencies {
  accounts: AccountRepository;
  folders: FolderRepository;
  discovery: ProviderDiscovery;
  credentialService: CredentialService;
  oauthService: OAuthService;
  draftService: DraftService;
  statusService: AccountStatusService;
  coordinator: SyncCoordinator;
  events: EventBus;
  logger: Logger;
}

interface ServerCandidates {
  imap: ServerEndpoint;
  smtp: ServerEndpoint[];
}

interface VerifiedCredential {
  email: string;
  credential: AccountCredential;
  authentication: MailAuthentication;
}

/** 授权码里的空格只是网页排版（Google 显示为四段）；长度吻合时才去除，避免误改真实密码 */
function normalizePassword(password: string, provider: ProviderDefinition): string {
  if (provider.id === 'custom') {
    return password;
  }
  const compactPassword = password.replace(/\s+/g, '');
  return compactPassword.length === provider.credentialLength ? compactPassword : password.trim();
}

/** 明文连接会把密码暴露给沿途网络，只允许用于本机上的邮件服务 */
function assertSecureEndpoint(endpoint: ServerEndpoint): void {
  if (endpoint.security === 'none' && !isLoopbackHost(endpoint.host)) {
    throw new AppError('INSECURE_ENDPOINT_REJECTED');
  }
}

export class AccountService {
  readonly #dependencies: AccountServiceDependencies;

  constructor(dependencies: AccountServiceDependencies) {
    this.#dependencies = dependencies;
  }

  list(): AccountDto[] {
    const { accounts, statusService } = this.#dependencies;
    return accounts.list().map((account) => statusService.toDto(account));
  }

  discover(email: string): Promise<ProviderDiscoveryDto> {
    return this.#dependencies.discovery.discover(email.trim());
  }

  /** 先用真实登录验证收信与发信，全部确认可用后才保存，不留下打不开的账户 */
  async create(body: CreateAccountBody): Promise<AccountDto> {
    const { accounts, folders, credentialService, oauthService, coordinator, statusService, events } = this.#dependencies;
    const provider = getProvider(body.providerId);
    const { email, credential, authentication } = this.#prepareCredential(body, provider);
    if (accounts.findByEmail(email)) {
      throw new AppError('ACCOUNT_ALREADY_EXISTS');
    }
    const servers = this.#resolveServers(body, provider, email);
    const proxyUrl = credentialService.resolveProxyUrl(body.useProxy);

    const { client, username } = await this.#runStep(body.setupId, 'imap', () =>
      this.#openMailbox({ body, provider, email, authentication, endpoint: servers.imap, proxyUrl }),
    );
    let folderDescriptors: FolderDescriptor[];
    try {
      folderDescriptors = await this.#runStep(body.setupId, 'folders', () => this.#readFolders(client));
    } finally {
      void closeImapClient(client);
    }
    const smtpUsername = body.loginName ?? email;
    const smtpEndpoint = await this.#verifyOutgoing(body, provider, servers.smtp, { username: smtpUsername, authentication, proxyUrl });

    const account: AccountRecord = {
      id: randomUUID(),
      email,
      displayName: body.displayName.trim(),
      providerId: provider.id,
      authMethod: provider.authMethod,
      imap: servers.imap,
      imapUsername: username,
      smtp: smtpEndpoint,
      smtpUsername,
      useProxy: body.useProxy,
      outgoingChannel: 'smtp',
      signatureHtml: '',
      sortOrder: accounts.nextSortOrder(),
      lastSyncedAt: null,
      createdAt: Date.now(),
    };
    accounts.insert(account, credentialService.seal(account.id, credential));
    folders.replaceTree(account.id, folderDescriptors);
    if (body.credential.kind === 'oauth2') {
      oauthService.discardGrant(body.credential.grantId);
    }
    coordinator.start(account.id);
    statusService.publish(account.id);
    events.publish({ type: 'folders.changed', accountId: account.id });
    return statusService.toDto(account);
  }

  async update(accountId: string, changes: UpdateAccountBody): Promise<AccountDto> {
    const { accounts, coordinator, statusService } = this.#dependencies;
    const account = this.#requireAccount(accountId);
    const nextAccount: AccountRecord = {
      ...account,
      displayName: changes.displayName?.trim() ?? account.displayName,
      signatureHtml: changes.signatureHtml ?? account.signatureHtml,
      useProxy: changes.useProxy ?? account.useProxy,
      sortOrder: changes.sortOrder ?? account.sortOrder,
      imap: changes.servers?.imap ?? account.imap,
      smtp: changes.servers?.smtp ?? account.smtp,
    };
    if (changes.servers) {
      await this.#verifyServers(nextAccount, changes.servers);
      accounts.updateServers(accountId, changes.servers);
    }
    accounts.updateProfile(accountId, nextAccount);
    if (changes.servers || nextAccount.useProxy !== account.useProxy) {
      await coordinator.restart(accountId);
    }
    statusService.publish(accountId);
    return statusService.toDto(this.#requireAccount(accountId));
  }

  /** 新授权码先验证再保存，填错时不影响仍在使用的旧凭据 */
  async updatePassword(accountId: string, rawPassword: string): Promise<AccountDto> {
    const { credentialService, coordinator, statusService, logger } = this.#dependencies;
    const account = this.#requireAccount(accountId);
    const provider = getProvider(account.providerId);
    if (account.authMethod !== 'password') {
      throw new AppError('VALIDATION_FAILED', { message: '这个账户通过 Microsoft 登录，请重新授权' });
    }
    const password = normalizePassword(rawPassword, provider);
    const client = await openImapClient(
      {
        endpoint: account.imap,
        username: account.imapUsername,
        authentication: { kind: 'password', password },
        proxyUrl: credentialService.resolveProxyUrl(account.useProxy),
        traits: provider.traits,
      },
      'transient',
      logger,
    );
    void closeImapClient(client);
    credentialService.savePassword(accountId, password);
    await coordinator.restart(accountId);
    return statusService.toDto(account);
  }

  synchronize(accountId: string): void {
    this.#requireAccount(accountId);
    this.#dependencies.coordinator.synchronizeNow(accountId);
  }

  /** 只移除本机数据，服务器上的邮件不受影响 */
  async remove(accountId: string): Promise<void> {
    const { accounts, coordinator, statusService, draftService, events } = this.#dependencies;
    this.#requireAccount(accountId);
    await coordinator.stop(accountId);
    accounts.delete(accountId);
    statusService.remove(accountId);
    await draftService.removeOrphanedFiles();
    events.publish({ type: 'account.removed', accountId });
  }

  // ---------- 接入验证 ----------

  /** OAuth2 账户以微软确认的邮箱为准：XOAUTH2 不接受别名 */
  #prepareCredential(body: CreateAccountBody, provider: ProviderDefinition): VerifiedCredential {
    if (body.credential.kind === 'oauth2') {
      const { tokens, email } = this.#dependencies.oauthService.peekGrant(body.credential.grantId);
      return {
        email: email ?? body.email.trim(),
        credential: { kind: 'oauth2', mail: tokens, graphSend: null },
        authentication: { kind: 'oauth2', accessToken: tokens.accessToken, expiresAt: tokens.expiresAt },
      };
    }
    if (provider.authMethod === 'oauth2') {
      throw new AppError('OAUTH_AUTHORIZATION_FAILED', { message: `${provider.name} 只支持 Microsoft 登录，不接受密码` });
    }
    const password = normalizePassword(body.credential.password, provider);
    return {
      email: body.email.trim(),
      credential: { kind: 'password', password },
      authentication: { kind: 'password', password },
    };
  }

  #resolveServers(body: CreateAccountBody, provider: ProviderDefinition, email: string): ServerCandidates {
    if (body.servers) {
      assertSecureEndpoint(body.servers.imap);
      assertSecureEndpoint(body.servers.smtp);
      return { imap: body.servers.imap, smtp: [body.servers.smtp] };
    }
    const domain = extractDomain(email);
    const serverProfile =
      provider.serverProfiles.find((profile) => profile.id === body.serverProfileId) ??
      provider.serverProfiles.find((profile) => profile.domains.includes(domain)) ??
      provider.serverProfiles[0];
    if (!serverProfile) {
      throw new AppError('SERVER_ENDPOINT_REQUIRED');
    }
    return { imap: serverProfile.imap, smtp: serverProfile.smtp };
  }

  /** 部分服务商只认 @ 之前的用户名；仅在密码被拒时才尝试下一种写法 */
  async #openMailbox(options: {
    body: CreateAccountBody;
    provider: ProviderDefinition;
    email: string;
    authentication: MailAuthentication;
    endpoint: ServerEndpoint;
    proxyUrl: string | null;
  }): Promise<{ client: ImapFlow; username: string }> {
    const { body, provider, email, authentication, endpoint, proxyUrl } = options;
    const usernames = body.loginName
      ? [body.loginName]
      : provider.traits.imapUsernameFormats.map((format) =>
          format === 'full-address' ? email : email.slice(0, email.lastIndexOf('@')),
        );
    let lastFailure = new AppError('MAIL_AUTH_FAILED');
    for (const username of usernames) {
      try {
        const client = await openImapClient(
          { endpoint, username, authentication, proxyUrl, traits: provider.traits },
          'transient',
          this.#dependencies.logger,
        );
        return { client, username };
      } catch (error) {
        lastFailure = mapMailError(error);
        if (lastFailure.code !== 'MAIL_AUTH_FAILED') {
          break;
        }
      }
    }
    throw lastFailure;
  }

  /** 顺带打开一次收件箱：网易的“不安全登录”、微软未开启 IMAP 都要到这一步才会暴露 */
  async #readFolders(client: ImapFlow): Promise<FolderDescriptor[]> {
    try {
      const descriptors = await readFolderDescriptors(client);
      await client.mailboxOpen('INBOX', { readOnly: true });
      return descriptors;
    } catch (error) {
      throw mapMailError(error);
    }
  }

  /** 发信不通时，用户可以选择先只收信；端口仍会保存，网络恢复后无需重新配置 */
  async #verifyOutgoing(
    body: CreateAccountBody,
    provider: ProviderDefinition,
    candidates: ServerEndpoint[],
    options: { username: string; authentication: MailAuthentication; proxyUrl: string | null },
  ): Promise<ServerEndpoint> {
    const [preferredEndpoint] = candidates;
    if (!preferredEndpoint) {
      throw new AppError('SERVER_ENDPOINT_REQUIRED');
    }
    this.#publishProgress(body.setupId, 'smtp', 'running', null);
    try {
      const { session, endpoint } = await connectSmtp(options, candidates);
      session.close();
      this.#publishProgress(body.setupId, 'smtp', 'done', null);
      return endpoint;
    } catch (error) {
      // 走到这里说明收信已经验证通过
      const failure = explainBlockedSmtp(mapMailError(error));
      // SMTP 被停用或被拦截，而服务商另有 HTTPS 接口时可以补救：先接入收信，再引导用户换一条路发信
      const isRemediable = provider.webSendChannel !== null && (failure.code === 'MAIL_SMTP_AUTH_DISABLED' || failure.code === 'MAIL_SMTP_BLOCKED');
      const canContinue = body.allowReceiveOnly || isRemediable;
      this.#publishProgress(body.setupId, 'smtp', canContinue ? 'skipped' : 'failed', failure);
      if (canContinue) {
        return preferredEndpoint;
      }
      throw failure;
    }
  }

  async #verifyServers(account: AccountRecord, servers: ServerPair): Promise<void> {
    const { credentialService, logger } = this.#dependencies;
    assertSecureEndpoint(servers.imap);
    assertSecureEndpoint(servers.smtp);
    const client = await openImapClient(await credentialService.resolveImapConnection(account), 'transient', logger);
    void closeImapClient(client);
  }

  async #runStep<TResult>(setupId: string, step: SetupStep, task: () => Promise<TResult>): Promise<TResult> {
    this.#publishProgress(setupId, step, 'running', null);
    try {
      const result = await task();
      this.#publishProgress(setupId, step, 'done', null);
      return result;
    } catch (error) {
      const failure = mapMailError(error);
      this.#publishProgress(setupId, step, 'failed', failure);
      throw failure;
    }
  }

  #publishProgress(setupId: string, step: SetupStep, state: SetupStepState, failure: AppError | null): void {
    this.#dependencies.events.publish({
      type: 'account.setup-progress',
      setupId,
      step,
      state,
      failure: failure?.toFailure() ?? null,
    });
  }

  #requireAccount(accountId: string): AccountRecord {
    const account = this.#dependencies.accounts.findById(accountId);
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    return account;
  }
}

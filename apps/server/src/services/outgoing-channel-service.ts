import type { AccountDto, OutgoingChannel, WebSendAuthorizationDto } from '@volant/shared/contracts';
import { getProvider, type ServerEndpoint } from '@volant/shared/providers';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import { explainBlockedSmtp, isConnectivityFailure, mapMailError } from '../mail/mail-error-mapper.ts';
import { verifyGmailAccess, sendViaGmail } from '../mail/outgoing/gmail-sender.ts';
import { sendViaGraph } from '../mail/outgoing/graph-sender.ts';
import type { ComposedMail } from '../mail/outgoing/mime-composer.ts';
import { type ConnectedSmtp, connectSmtp, isSameEndpoint } from '../mail/outgoing/smtp-connector.ts';
import type { DeliveryReceipt } from '../mail/outgoing/smtp-session.ts';
import { isServerReachable } from '../mail/server-reachability.ts';
import type { AccountRecord } from '../models/account-record.ts';
import { AppError } from '../utils/app-error.ts';
import type { AccountStatusService } from './account-status-service.ts';
import type { CredentialService } from './credential-service.ts';

interface OutgoingChannelServiceDependencies {
  accounts: AccountRepository;
  credentialService: CredentialService;
  statusService: AccountStatusService;
  graphSendUrl: string;
  gmailSendUrl: string;
}

/** 走接口投递时服务器要么整封收下、要么整封拒绝，没有“部分收件人被拒收” */
const FULLY_ACCEPTED: DeliveryReceipt = { rejectedRecipients: [] };

/** 同一线路的其他端口可作为备用；自定义服务器只使用用户填写的地址 */
export function listSmtpCandidates(account: Pick<AccountRecord, 'providerId' | 'smtp'>): ServerEndpoint[] {
  const siblingEndpoints = getProvider(account.providerId)
    .serverProfiles.filter((profile) => profile.smtp.some((endpoint) => endpoint.host === account.smtp.host))
    .flatMap((profile) => profile.smtp)
    .filter((endpoint) => !isSameEndpoint(endpoint, account.smtp));
  return [account.smtp, ...siblingEndpoints];
}

/** 决定一封信从哪条路寄出：SMTP，或服务商的 HTTPS 接口 */
export class OutgoingChannelService {
  readonly #dependencies: OutgoingChannelServiceDependencies;

  constructor(dependencies: OutgoingChannelServiceDependencies) {
    this.#dependencies = dependencies;
  }

  async transmit(account: AccountRecord, mail: ComposedMail): Promise<DeliveryReceipt> {
    const { graphSendUrl, credentialService } = this.#dependencies;
    // 接口按邮件头里的名单投递，因此使用保留了密送名单的那一份
    const mime = mail.archiveCopy;
    switch (account.outgoingChannel) {
      case 'graph':
        await sendViaGraph({
          sendUrl: graphSendUrl,
          accessToken: await credentialService.resolveWebSendToken(account, 'graph-send'),
          mime,
          proxyUrl: credentialService.resolveProxyUrl(account.useProxy),
        });
        return FULLY_ACCEPTED;
      case 'gmail-api':
        await sendViaGmail({ ...(await this.#resolveGmailAccess(account)), mime });
        return FULLY_ACCEPTED;
      case 'smtp':
        return this.#transmitViaSmtp(account, mail);
    }
  }

  describeAuthorization(accountId: string): WebSendAuthorizationDto {
    const { credentialService } = this.#dependencies;
    const { webSendChannel } = getProvider(this.#requireAccount(accountId).providerId);
    return {
      isAuthorized: webSendChannel !== null && credentialService.isAuthorized(accountId, webSendChannel === 'graph' ? 'graph-send' : 'gmail-send'),
      googleClientId: credentialService.findGmailGrant(accountId)?.application.clientId ?? null,
    };
  }

  /** 切换之前先确认新的通道真的可用，避免用户以为已经解决，下一封信仍然寄不出去 */
  async select(accountId: string, channel: OutgoingChannel): Promise<AccountDto> {
    const { accounts, credentialService, statusService } = this.#dependencies;
    const account = this.#requireAccount(accountId);
    if (channel !== 'smtp' && getProvider(account.providerId).webSendChannel !== channel) {
      throw new AppError('VALIDATION_FAILED', { message: '这个邮箱不支持所选的发信方式' });
    }
    if (channel === 'graph') {
      await credentialService.resolveWebSendToken(account, 'graph-send');
    } else if (channel === 'gmail-api') {
      await verifyGmailAccess(await this.#resolveGmailAccess(account));
    }
    accounts.updateOutgoingChannel(accountId, channel);
    // 界面随之更新；排队等待重试的邮件也会立即改走新的通道
    statusService.publish(accountId);
    return statusService.toDto(this.#requireAccount(accountId));
  }

  async #resolveGmailAccess(account: AccountRecord): Promise<{ sendUrl: string; accessToken: string; proxyUrl: string | null }> {
    const { credentialService, gmailSendUrl } = this.#dependencies;
    return {
      sendUrl: gmailSendUrl,
      accessToken: await credentialService.resolveWebSendToken(account, 'gmail-send'),
      proxyUrl: credentialService.resolveProxyUrl(account.useProxy),
    };
  }

  async #transmitViaSmtp(account: AccountRecord, mail: ComposedMail): Promise<DeliveryReceipt> {
    const { session, endpoint } = await this.#connectSmtp(account);
    if (!isSameEndpoint(endpoint, account.smtp)) {
      this.#dependencies.accounts.updateSmtpEndpoint(account.id, endpoint);
    }
    try {
      return await session.send(mail.envelope, mail.raw);
    } finally {
      session.close();
    }
  }

  async #connectSmtp(account: AccountRecord): Promise<ConnectedSmtp> {
    const { credentialService } = this.#dependencies;
    const options = await credentialService.resolveSmtpConnection(account);
    try {
      return await connectSmtp(options, listSmtpCandidates(account));
    } catch (error) {
      const failure = mapMailError(error);
      const isBlocked = isConnectivityFailure(failure) && (await isServerReachable(account.imap, options.proxyUrl));
      throw isBlocked ? explainBlockedSmtp(failure) : failure;
    }
  }

  #requireAccount(accountId: string): AccountRecord {
    const account = this.#dependencies.accounts.findById(accountId);
    if (!account) {
      throw new AppError('ACCOUNT_NOT_FOUND');
    }
    return account;
  }
}

import type { AccountDto, AccountStatus, FailureInfo } from '@volant/shared/contracts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import type { AccountRecord } from '../models/account-record.ts';

interface AccountStatusSnapshot {
  status: AccountStatus;
  failure: FailureInfo | null;
}

const INITIAL_STATUS: AccountStatusSnapshot = { status: 'connecting', failure: null };

/** 账户的运行时状态只存在于内存，与数据库中的资料合并后提供给界面 */
export class AccountStatusService {
  readonly #accounts: AccountRepository;
  readonly #events: EventBus;
  readonly #snapshots = new Map<string, AccountStatusSnapshot>();

  constructor(dependencies: { accounts: AccountRepository; events: EventBus }) {
    this.#accounts = dependencies.accounts;
    this.#events = dependencies.events;
  }

  update(accountId: string, status: AccountStatus, failure: FailureInfo | null): void {
    const previous = this.#snapshots.get(accountId);
    // 重连等待期间保留上一次的失败原因，用户才能知道为什么一直连不上
    const nextFailure = status === 'connecting' ? (previous?.failure ?? null) : failure;
    this.#snapshots.set(accountId, { status, failure: nextFailure });
    this.publish(accountId);
  }

  isOnline(accountId: string): boolean {
    return this.#snapshots.get(accountId)?.status === 'online';
  }

  remove(accountId: string): void {
    this.#snapshots.delete(accountId);
  }

  publish(accountId: string): void {
    const account = this.#accounts.findById(accountId);
    if (account) {
      this.#events.publish({ type: 'account.updated', account: this.toDto(account) });
    }
  }

  toDto(account: AccountRecord): AccountDto {
    const { status, failure } = this.#snapshots.get(account.id) ?? INITIAL_STATUS;
    return {
      id: account.id,
      email: account.email,
      displayName: account.displayName,
      providerId: account.providerId,
      authMethod: account.authMethod,
      imap: account.imap,
      smtp: account.smtp,
      useProxy: account.useProxy,
      outgoingChannel: account.outgoingChannel,
      signatureHtml: account.signatureHtml,
      sortOrder: account.sortOrder,
      lastSyncedAt: account.lastSyncedAt,
      status,
      failure,
    };
  }
}

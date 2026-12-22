import type { OutgoingChannel } from '@volant/shared/contracts';
import type { AuthMethod, ConnectionSecurity, ProviderId, ServerEndpoint } from '@volant/shared/providers';
import type { AccountRecord } from '../../models/account-record.ts';
import type { SealedSecret } from '../../security/credential-vault.ts';
import { type Database, fromFlag, toFlag } from '../database.ts';

interface AccountRow {
  id: string;
  email: string;
  display_name: string;
  provider_id: string;
  auth_method: string;
  imap_host: string;
  imap_port: number;
  imap_security: string;
  imap_username: string;
  smtp_host: string;
  smtp_port: number;
  smtp_security: string;
  smtp_username: string;
  use_proxy: number;
  outgoing_channel: string;
  signature_html: string;
  sort_order: number;
  last_synced_at: number | null;
  created_at: number;
}

function toAccountRecord(row: AccountRow): AccountRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    providerId: row.provider_id as ProviderId,
    authMethod: row.auth_method as AuthMethod,
    imap: { host: row.imap_host, port: row.imap_port, security: row.imap_security as ConnectionSecurity },
    imapUsername: row.imap_username,
    smtp: { host: row.smtp_host, port: row.smtp_port, security: row.smtp_security as ConnectionSecurity },
    smtpUsername: row.smtp_username,
    useProxy: fromFlag(row.use_proxy),
    outgoingChannel: row.outgoing_channel as OutgoingChannel,
    signatureHtml: row.signature_html,
    sortOrder: row.sort_order,
    lastSyncedAt: row.last_synced_at,
    createdAt: row.created_at,
  };
}

export class AccountRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  list(): AccountRecord[] {
    return this.#database
      .all<AccountRow>('SELECT * FROM accounts ORDER BY sort_order, created_at')
      .map(toAccountRecord);
  }

  findById(accountId: string): AccountRecord | null {
    const row = this.#database.get<AccountRow>('SELECT * FROM accounts WHERE id = :accountId', { accountId });
    return row ? toAccountRecord(row) : null;
  }

  findByEmail(email: string): AccountRecord | null {
    const row = this.#database.get<AccountRow>('SELECT * FROM accounts WHERE email = :email', { email });
    return row ? toAccountRecord(row) : null;
  }

  insert(account: AccountRecord, sealedCredential: SealedSecret): void {
    this.#database.transaction(() => {
      this.#database.run(
        `INSERT INTO accounts (
           id, email, display_name, provider_id, auth_method,
           imap_host, imap_port, imap_security, imap_username,
           smtp_host, smtp_port, smtp_security, smtp_username,
           use_proxy, outgoing_channel, signature_html, sort_order, created_at
         ) VALUES (
           :id, :email, :displayName, :providerId, :authMethod,
           :imapHost, :imapPort, :imapSecurity, :imapUsername,
           :smtpHost, :smtpPort, :smtpSecurity, :smtpUsername,
           :useProxy, :outgoingChannel, :signatureHtml, :sortOrder, :createdAt
         )`,
        {
          id: account.id,
          email: account.email,
          displayName: account.displayName,
          providerId: account.providerId,
          authMethod: account.authMethod,
          imapHost: account.imap.host,
          imapPort: account.imap.port,
          imapSecurity: account.imap.security,
          imapUsername: account.imapUsername,
          smtpHost: account.smtp.host,
          smtpPort: account.smtp.port,
          smtpSecurity: account.smtp.security,
          smtpUsername: account.smtpUsername,
          useProxy: toFlag(account.useProxy),
          outgoingChannel: account.outgoingChannel,
          signatureHtml: account.signatureHtml,
          sortOrder: account.sortOrder,
          createdAt: account.createdAt,
        },
      );
      this.saveCredential(account.id, sealedCredential);
    });
  }

  updateProfile(
    accountId: string,
    profile: Pick<AccountRecord, 'displayName' | 'signatureHtml' | 'useProxy' | 'sortOrder'>,
  ): void {
    this.#database.run(
      `UPDATE accounts
       SET display_name = :displayName, signature_html = :signatureHtml, use_proxy = :useProxy, sort_order = :sortOrder
       WHERE id = :accountId`,
      {
        accountId,
        displayName: profile.displayName,
        signatureHtml: profile.signatureHtml,
        useProxy: toFlag(profile.useProxy),
        sortOrder: profile.sortOrder,
      },
    );
  }

  updateServers(accountId: string, servers: { imap: ServerEndpoint; smtp: ServerEndpoint }): void {
    this.#database.transaction(() => {
      this.#database.run(
        'UPDATE accounts SET imap_host = :host, imap_port = :port, imap_security = :security WHERE id = :accountId',
        { accountId, host: servers.imap.host, port: servers.imap.port, security: servers.imap.security },
      );
      this.updateSmtpEndpoint(accountId, servers.smtp);
    });
  }

  /** 发信时若主端口不通而备用端口可用，记住可用的那个 */
  updateSmtpEndpoint(accountId: string, endpoint: ServerEndpoint): void {
    this.#database.run(
      'UPDATE accounts SET smtp_host = :host, smtp_port = :port, smtp_security = :security WHERE id = :accountId',
      { accountId, host: endpoint.host, port: endpoint.port, security: endpoint.security },
    );
  }

  updateOutgoingChannel(accountId: string, outgoingChannel: OutgoingChannel): void {
    this.#database.run('UPDATE accounts SET outgoing_channel = :outgoingChannel WHERE id = :accountId', {
      accountId,
      outgoingChannel,
    });
  }

  touchSyncedAt(accountId: string, syncedAt: number): void {
    this.#database.run('UPDATE accounts SET last_synced_at = :syncedAt WHERE id = :accountId', { accountId, syncedAt });
  }

  delete(accountId: string): void {
    this.#database.run('DELETE FROM accounts WHERE id = :accountId', { accountId });
  }

  nextSortOrder(): number {
    const row = this.#database.get<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM accounts');
    return row?.next ?? 0;
  }

  saveCredential(accountId: string, sealed: SealedSecret): void {
    this.#database.run(
      `INSERT INTO account_credentials (account_id, iv, auth_tag, ciphertext, updated_at)
       VALUES (:accountId, :iv, :authTag, :ciphertext, :updatedAt)
       ON CONFLICT (account_id) DO UPDATE SET
         iv = excluded.iv, auth_tag = excluded.auth_tag, ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`,
      { accountId, iv: sealed.iv, authTag: sealed.authTag, ciphertext: sealed.ciphertext, updatedAt: Date.now() },
    );
  }

  findCredential(accountId: string): SealedSecret | null {
    const row = this.#database.get<{ iv: Uint8Array; auth_tag: Uint8Array; ciphertext: Uint8Array }>(
      'SELECT iv, auth_tag, ciphertext FROM account_credentials WHERE account_id = :accountId',
      { accountId },
    );
    return row ? { iv: row.iv, authTag: row.auth_tag, ciphertext: row.ciphertext } : null;
  }
}

import type { ContactDto, MailAddress } from '@volant/shared/contracts';
import { toLikePattern } from '../../utils/search-text.ts';
import type { Database } from '../database.ts';

/** 联系人由往来邮件自动沉淀，不需要用户维护 */
export class ContactRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  record(addresses: MailAddress[], direction: 'sent' | 'received', contactedAt: number): void {
    for (const { address, name } of addresses) {
      if (!address.includes('@')) {
        continue;
      }
      this.#database.run(
        `INSERT INTO contacts (address, name, sent_count, received_count, last_contacted_at)
         VALUES (:address, :name, :sentCount, :receivedCount, :contactedAt)
         ON CONFLICT (address) DO UPDATE SET
           name = CASE WHEN excluded.name <> '' AND excluded.last_contacted_at >= last_contacted_at THEN excluded.name ELSE name END,
           sent_count = sent_count + excluded.sent_count,
           received_count = received_count + excluded.received_count,
           last_contacted_at = MAX(last_contacted_at, excluded.last_contacted_at)`,
        {
          address,
          name,
          sentCount: direction === 'sent' ? 1 : 0,
          receivedCount: direction === 'received' ? 1 : 0,
          contactedAt,
        },
      );
    }
  }

  /** 主动写过信的联系人优先；自动通知类地址排在最后 */
  suggest(keyword: string, limit: number): ContactDto[] {
    return this.#database.all<ContactDto>(
      `SELECT name, address FROM contacts
       WHERE name LIKE :pattern ESCAPE '\\' OR address LIKE :pattern ESCAPE '\\'
       ORDER BY
         address LIKE '%noreply%' OR address LIKE '%no-reply%' OR address LIKE '%donotreply%',
         sent_count > 0 DESC, sent_count DESC, last_contacted_at DESC
       LIMIT :limit`,
      { pattern: toLikePattern(keyword), limit },
    );
  }

  isTrustedSender(address: string): boolean {
    return (
      this.#database.get<{ found: number }>('SELECT 1 AS found FROM trusted_senders WHERE address = :address', {
        address,
      }) !== undefined
    );
  }

  trustSender(address: string): void {
    this.#database.run(
      'INSERT INTO trusted_senders (address, created_at) VALUES (:address, :createdAt) ON CONFLICT (address) DO NOTHING',
      { address, createdAt: Date.now() },
    );
  }
}

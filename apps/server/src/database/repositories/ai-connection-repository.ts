import { AI_SERVICE_IDS, type AiServiceId } from '@volant/shared/ai';
import type { AiConnectionRecord } from '../../models/ai-record.ts';
import type { SealedSecret } from '../../security/credential-vault.ts';
import { type Database, fromFlag, toFlag } from '../database.ts';

interface AiConnectionRow {
  service_id: string;
  base_url: string;
  model: string;
  use_proxy: number;
  is_active: number;
  has_key: number;
}

const SELECT_CONNECTION = `
  SELECT service_id, base_url, model, use_proxy, is_active, ciphertext IS NOT NULL AS has_key FROM ai_connections`;

function toConnectionRecord(row: AiConnectionRow): AiConnectionRecord {
  return {
    serviceId: row.service_id as AiServiceId,
    baseUrl: row.base_url,
    model: row.model,
    useProxy: fromFlag(row.use_proxy),
    isActive: fromFlag(row.is_active),
    hasKey: fromFlag(row.has_key),
  };
}

export class AiConnectionRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  /** 服务目录可能随版本增减，已经不认识的服务直接忽略 */
  list(): AiConnectionRecord[] {
    return this.#database
      .all<AiConnectionRow>(`${SELECT_CONNECTION} ORDER BY updated_at DESC`)
      .map(toConnectionRecord)
      .filter(({ serviceId }) => AI_SERVICE_IDS.includes(serviceId));
  }

  find(serviceId: AiServiceId): AiConnectionRecord | null {
    return this.list().find((connection) => connection.serviceId === serviceId) ?? null;
  }

  findActive(): AiConnectionRecord | null {
    return this.list().find(({ isActive }) => isActive) ?? null;
  }

  /** 保存后立即成为当前使用的服务 */
  save(connection: Omit<AiConnectionRecord, 'isActive' | 'hasKey'>, sealedKey: SealedSecret | null): void {
    this.#database.transaction(() => {
      this.#database.run(
        `INSERT INTO ai_connections (service_id, base_url, model, use_proxy, iv, auth_tag, ciphertext, updated_at)
         VALUES (:serviceId, :baseUrl, :model, :useProxy, :iv, :authTag, :ciphertext, :updatedAt)
         ON CONFLICT (service_id) DO UPDATE SET
           base_url = excluded.base_url, model = excluded.model, use_proxy = excluded.use_proxy,
           iv = excluded.iv, auth_tag = excluded.auth_tag, ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`,
        {
          serviceId: connection.serviceId,
          baseUrl: connection.baseUrl,
          model: connection.model,
          useProxy: toFlag(connection.useProxy),
          iv: sealedKey?.iv ?? null,
          authTag: sealedKey?.authTag ?? null,
          ciphertext: sealedKey?.ciphertext ?? null,
          updatedAt: Date.now(),
        },
      );
      this.activate(connection.serviceId);
    });
  }

  activate(serviceId: AiServiceId): void {
    this.#database.transaction(() => {
      this.#database.run('UPDATE ai_connections SET is_active = 0 WHERE is_active = 1');
      this.#database.run('UPDATE ai_connections SET is_active = 1 WHERE service_id = :serviceId', { serviceId });
    });
  }

  delete(serviceId: AiServiceId): void {
    this.#database.run('DELETE FROM ai_connections WHERE service_id = :serviceId', { serviceId });
  }

  findSealedKey(serviceId: AiServiceId): SealedSecret | null {
    const row = this.#database.get<{ iv: Uint8Array; auth_tag: Uint8Array; ciphertext: Uint8Array }>(
      'SELECT iv, auth_tag, ciphertext FROM ai_connections WHERE service_id = :serviceId AND ciphertext IS NOT NULL',
      { serviceId },
    );
    return row ? { iv: row.iv, authTag: row.auth_tag, ciphertext: row.ciphertext } : null;
  }
}

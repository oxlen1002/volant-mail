import type { AiLanguage } from '@volant/shared/ai';
import type { SummaryRecord } from '../../models/ai-record.ts';
import { type Database, fromFlag, toFlag } from '../database.ts';

interface SummaryRow {
  source_hash: string;
  message_id: number;
  content: string;
  message_count: number;
  is_truncated: number;
  service_name: string;
  model: string;
  created_at: number;
}

/** 总结与译文的本地缓存：重复打开不再消耗额度，断网时也能查看 */
export class AiResultRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  findSummary(sourceHash: string): SummaryRecord | null {
    const row = this.#database.get<SummaryRow>('SELECT * FROM message_summaries WHERE source_hash = :sourceHash', { sourceHash });
    return row
      ? {
          sourceHash: row.source_hash,
          messageId: row.message_id,
          content: row.content,
          messageCount: row.message_count,
          isTruncated: fromFlag(row.is_truncated),
          serviceName: row.service_name,
          model: row.model,
          createdAt: row.created_at,
        }
      : null;
  }

  /** 生成期间邮件可能已被删除，此时不再保存 */
  saveSummary(summary: SummaryRecord): void {
    this.#database.run(
      `INSERT INTO message_summaries (source_hash, message_id, content, message_count, is_truncated, service_name, model, created_at)
       SELECT :sourceHash, id, :content, :messageCount, :isTruncated, :serviceName, :model, :createdAt
       FROM messages WHERE id = :messageId
       ON CONFLICT (source_hash) DO UPDATE SET
         message_id = excluded.message_id, content = excluded.content,
         service_name = excluded.service_name, model = excluded.model, created_at = excluded.created_at`,
      {
        sourceHash: summary.sourceHash,
        messageId: summary.messageId,
        content: summary.content,
        messageCount: summary.messageCount,
        isTruncated: toFlag(summary.isTruncated),
        serviceName: summary.serviceName,
        model: summary.model,
        createdAt: summary.createdAt,
      },
    );
  }

  /** 以原文摘要为键，返回这封邮件已经译好的全部段落 */
  listTranslations(messageId: number, language: AiLanguage): Map<string, string> {
    const rows = this.#database.all<{ source_hash: string; text: string }>(
      'SELECT source_hash, text FROM message_translations WHERE message_id = :messageId AND language = :language',
      { messageId, language },
    );
    return new Map(rows.map((row) => [row.source_hash, row.text]));
  }

  saveTranslation(translation: { messageId: number; language: AiLanguage; sourceHash: string; text: string }): void {
    this.#database.run(
      `INSERT INTO message_translations (message_id, language, source_hash, text)
       SELECT id, :language, :sourceHash, :text FROM messages WHERE id = :messageId
       ON CONFLICT (message_id, language, source_hash) DO UPDATE SET text = excluded.text`,
      translation,
    );
  }

  clear(): void {
    this.#database.transaction(() => {
      this.#database.run('DELETE FROM message_summaries');
      this.#database.run('DELETE FROM message_translations');
    });
  }
}

import type { OperationPayload, OperationRecord } from '../../models/operation-record.ts';
import type { Database } from '../database.ts';

interface OperationRow {
  id: number;
  batch_id: string;
  account_id: string;
  payload_json: string;
  execute_at: number;
  attempt_count: number;
}

function toOperationRecord(row: OperationRow): OperationRecord {
  return {
    id: row.id,
    batchId: row.batch_id,
    accountId: row.account_id,
    payload: JSON.parse(row.payload_json) as OperationPayload,
    executeAt: row.execute_at,
    attemptCount: row.attempt_count,
  };
}

export class OperationRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  insert(operation: Omit<OperationRecord, 'id' | 'attemptCount'>): number {
    return this.#database.run(
      `INSERT INTO operations (batch_id, account_id, payload_json, execute_at)
       VALUES (:batchId, :accountId, :payloadJson, :executeAt)`,
      {
        batchId: operation.batchId,
        accountId: operation.accountId,
        payloadJson: JSON.stringify(operation.payload),
        executeAt: operation.executeAt,
      },
    ).lastInsertRowid;
  }

  listByBatch(batchId: string): OperationRecord[] {
    return this.#database
      .all<OperationRow>('SELECT * FROM operations WHERE batch_id = :batchId ORDER BY id', { batchId })
      .map(toOperationRecord);
  }

  listByAccount(accountId: string): OperationRecord[] {
    return this.#database
      .all<OperationRow>('SELECT * FROM operations WHERE account_id = :accountId ORDER BY id', { accountId })
      .map(toOperationRecord);
  }

  /**
   * 严格按提交顺序执行：先标星再移动的邮件，必须先把星标写到服务器，
   * 否则移动后旧文件夹里已没有这封邮件，标记会丢失。
   */
  findFirst(accountId: string): OperationRecord | null {
    const row = this.#database.get<OperationRow>(
      'SELECT * FROM operations WHERE account_id = :accountId ORDER BY id LIMIT 1',
      { accountId },
    );
    return row ? toOperationRecord(row) : null;
  }

  listAccountIds(): string[] {
    return this.#database
      .all<{ account_id: string }>('SELECT DISTINCT account_id FROM operations')
      .map((row) => row.account_id);
  }

  /** 只有服务器明确拒绝才计入次数；断网不算失败，恢复后会继续 */
  recordRejection(operationId: number, reason: string): void {
    this.#database.run(
      'UPDATE operations SET attempt_count = attempt_count + 1, last_error = :reason WHERE id = :operationId',
      { operationId, reason },
    );
  }

  /** 退出程序时取消宽限期，保证用户的操作不会因为关窗而丢失 */
  expireUndoWindow(now: number): void {
    this.#database.run('UPDATE operations SET execute_at = :now WHERE execute_at > :now', { now });
  }

  delete(operationId: number): void {
    this.#database.run('DELETE FROM operations WHERE id = :operationId', { operationId });
  }
}

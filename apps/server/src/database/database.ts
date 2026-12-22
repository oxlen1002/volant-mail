import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { applyMigrations } from './migrations.ts';

export type SqlParameters = Record<string, SQLInputValue>;

/**
 * node:sqlite 的轻量封装：缓存预编译语句，并提供可嵌套的事务。
 * 所有 SQL 都必须使用命名参数，禁止拼接用户输入。
 */
export class Database {
  readonly #connection: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();
  #transactionDepth = 0;

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.#connection = new DatabaseSync(filePath);
    this.#connection.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      PRAGMA temp_store = MEMORY;
    `);
    applyMigrations(this.#connection);
  }

  run(sql: string, parameters: SqlParameters = {}): { changes: number; lastInsertRowid: number } {
    const result = this.#prepare(sql).run(parameters);
    return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
  }

  get<TRow>(sql: string, parameters: SqlParameters = {}): TRow | undefined {
    return this.#prepare(sql).get(parameters) as TRow | undefined;
  }

  all<TRow>(sql: string, parameters: SqlParameters = {}): TRow[] {
    return this.#prepare(sql).all(parameters) as TRow[];
  }

  /** 嵌套调用时合并到最外层事务 */
  transaction<TResult>(work: () => TResult): TResult {
    if (this.#transactionDepth > 0) {
      return work();
    }
    this.#connection.exec('BEGIN IMMEDIATE');
    this.#transactionDepth += 1;
    try {
      const result = work();
      this.#connection.exec('COMMIT');
      return result;
    } catch (error) {
      this.#connection.exec('ROLLBACK');
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }

  close(): void {
    this.#statements.clear();
    this.#connection.exec('PRAGMA optimize');
    this.#connection.close();
  }

  #prepare(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.#connection.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }
}

export const toFlag = (value: boolean): number => (value ? 1 : 0);
export const fromFlag = (value: number): boolean => value === 1;

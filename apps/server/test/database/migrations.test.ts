import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { applyMigrations } from '../../src/database/migrations.ts';

/** 1.0.0 发布时的数据库版本 */
const FIRST_RELEASE_VERSION = 2;

function createFirstReleaseDatabase(): DatabaseSync {
  const connection = new DatabaseSync(':memory:');
  connection.exec('PRAGMA foreign_keys = ON');
  applyMigrations(connection, FIRST_RELEASE_VERSION);
  const insertAccount = connection.prepare(
    `INSERT INTO accounts (
       id, email, provider_id, auth_method, imap_host, imap_port, imap_security, imap_username,
       smtp_host, smtp_port, smtp_security, smtp_username, outgoing_channel, signature_html, created_at
     ) VALUES (?, ?, ?, ?, 'imap.test', 993, 'tls', 'user', 'smtp.test', 465, 'tls', 'user', ?, '<p>签名</p>', 1)`,
  );
  insertAccount.run('gmail', 'lin@gmail.test', 'gmail', 'password', 'smtp');
  insertAccount.run('outlook', 'lin@outlook.test', 'outlook', 'oauth2', 'graph');
  connection.exec(`
    INSERT INTO account_credentials VALUES ('gmail', x'01', x'02', x'03', 1);
    INSERT INTO folders (account_id, path, name) VALUES ('gmail', 'INBOX', '收件箱');
  `);
  return connection;
}

describe('数据库迁移', () => {
  it('从 1.0.0 升级后，账户、凭据与发信通道原样保留，并可以改用 Gmail 接口', () => {
    const connection = createFirstReleaseDatabase();
    applyMigrations(connection);

    const readAccounts = () =>
      connection.prepare('SELECT id, outgoing_channel, signature_html FROM accounts ORDER BY id').all().map((row) => ({ ...row }));
    assert.deepEqual(readAccounts(), [
      { id: 'gmail', outgoing_channel: 'smtp', signature_html: '<p>签名</p>' },
      { id: 'outlook', outgoing_channel: 'graph', signature_html: '<p>签名</p>' },
    ]);
    assert.equal(connection.prepare('SELECT COUNT(*) AS total FROM account_credentials').get()?.total, 1);
    assert.equal(connection.prepare('SELECT COUNT(*) AS total FROM folders').get()?.total, 1);
    assert.deepEqual(connection.prepare('PRAGMA foreign_key_check').all(), []);

    connection.exec("UPDATE accounts SET outgoing_channel = 'gmail-api' WHERE id = 'gmail'");
    assert.throws(() => connection.exec("UPDATE accounts SET outgoing_channel = 'unknown' WHERE id = 'gmail'"), /CHECK constraint/);
    connection.close();
  });

  it('重复执行不会改动已经是最新的数据库', () => {
    const connection = createFirstReleaseDatabase();
    applyMigrations(connection);
    const version = connection.prepare('PRAGMA user_version').get()?.user_version;
    applyMigrations(connection);
    assert.equal(connection.prepare('PRAGMA user_version').get()?.user_version, version);
    connection.close();
  });

  it('拒绝打开由更新版本创建的数据库', () => {
    const connection = createFirstReleaseDatabase();
    connection.exec('PRAGMA user_version = 999');
    assert.throws(() => applyMigrations(connection), /请升级程序/);
    connection.close();
  });
});

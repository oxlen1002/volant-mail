import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { APP_ID, DEFAULT_DATA_DIR_NAME } from '../../src/config/app-config.ts';
import { type Keychain, loadMasterKey } from '../../src/security/master-key-store.ts';
import { adoptLegacyDatabase, adoptLegacyDataDir, toKeychainAccount } from '../../src/storage/legacy-installation.ts';
import { createSilentLogger } from '../../src/utils/logger.ts';
import { createMemoryKeychain } from '../support/memory-keychain.ts';

const LEGACY_DIR_NAME = '.chisu-mail';
const LEGACY_DATABASE_NAME = 'chisu.db';
const LEGACY_SERVICE = 'chisu-mail';

let homeDir = '';
let dataDir = '';
let legacyDataDir = '';

beforeEach(() => {
  homeDir = mkdtempSync(path.join(tmpdir(), 'volant-legacy-'));
  dataDir = path.join(homeDir, DEFAULT_DATA_DIR_NAME);
  legacyDataDir = path.join(homeDir, LEGACY_DIR_NAME);
});
afterEach(() => rmSync(homeDir, { recursive: true, force: true, maxRetries: 5 }));

function writeLegacyDatabase(subject: string): DatabaseSync {
  mkdirSync(legacyDataDir, { recursive: true });
  const connection = new DatabaseSync(path.join(legacyDataDir, LEGACY_DATABASE_NAME));
  connection.exec('PRAGMA journal_mode = WAL; CREATE TABLE letters (subject TEXT);');
  connection.prepare('INSERT INTO letters VALUES (?)').run(subject);
  return connection;
}

function readSubjects(databasePath: string): unknown[] {
  const connection = new DatabaseSync(databasePath);
  const subjects = connection.prepare('SELECT subject FROM letters').all().map(({ subject }) => subject);
  connection.close();
  return subjects;
}

describe('接管旧数据目录', () => {
  it('第一次启动时把旧目录和数据库整体搬过来，内容不变', () => {
    writeLegacyDatabase('旧信').close();
    mkdirSync(path.join(legacyDataDir, 'draft-attachments'));
    writeFileSync(path.join(legacyDataDir, 'draft-attachments', 'note.txt'), '附件');

    assert.equal(adoptLegacyDataDir(dataDir), dataDir);
    assert.equal(existsSync(legacyDataDir), false);
    assert.equal(existsSync(path.join(dataDir, 'draft-attachments', 'note.txt')), true);

    const databasePath = path.join(dataDir, 'mail.db');
    assert.equal(adoptLegacyDatabase(databasePath), databasePath);
    assert.deepEqual(readSubjects(databasePath), ['旧信']);
    assert.equal(existsSync(path.join(dataDir, LEGACY_DATABASE_NAME)), false);
  });

  it('上次异常退出留下的预写日志不会丢', () => {
    const writer = writeLegacyDatabase('还在日志里的信');
    // 直接复制正在使用的三个文件，相当于进程被强行结束时磁盘上的样子
    const crashedDir = path.join(homeDir, 'crashed');
    mkdirSync(crashedDir);
    for (const suffix of ['', '-wal', '-shm']) {
      const source = path.join(legacyDataDir, `${LEGACY_DATABASE_NAME}${suffix}`);
      writeFileSync(path.join(crashedDir, `${LEGACY_DATABASE_NAME}${suffix}`), readFileSync(source));
    }
    writer.close();
    const databasePath = path.join(crashedDir, 'mail.db');
    assert.equal(adoptLegacyDatabase(databasePath), databasePath);
    assert.deepEqual(readSubjects(databasePath), ['还在日志里的信']);
  });

  it('旧目录被占用时原地继续使用，不会另起一份空数据', { skip: process.platform !== 'win32' && '只有 Windows 会锁定正在使用的文件' }, () => {
    const connection = writeLegacyDatabase('正在使用');
    try {
      assert.equal(adoptLegacyDataDir(dataDir), legacyDataDir);
      assert.equal(existsSync(dataDir), false);
    } finally {
      connection.close();
    }
    assert.equal(adoptLegacyDataDir(dataDir), dataDir);
  });

  it('新目录已经存在，或用户指定了其他目录时，不动旧目录', () => {
    writeLegacyDatabase('旧信').close();
    const customDir = path.join(homeDir, 'my-mail');
    assert.equal(adoptLegacyDataDir(customDir), customDir);
    mkdirSync(dataDir);
    assert.equal(adoptLegacyDataDir(dataDir), dataDir);
    assert.equal(existsSync(path.join(legacyDataDir, LEGACY_DATABASE_NAME)), true);
  });
});

describe('接管旧主密钥', () => {
  const legacyKey = Buffer.alloc(32, 7).toString('base64');

  async function loadKey(keychain: Keychain): Promise<string> {
    const { key } = await loadMasterKey({ dataDir, keyStorage: 'system-keychain', logger: createSilentLogger(), openKeychain: async () => keychain });
    return key.toString('base64');
  }

  it('更名后沿用原来的密钥，已保存的授权码仍能解开', async () => {
    const { keychain, entries } = createMemoryKeychain({ [`${LEGACY_SERVICE}/${toKeychainAccount(legacyDataDir)}`]: legacyKey });
    assert.equal(await loadKey(keychain), legacyKey);
    assert.equal(entries[`${APP_ID}/${toKeychainAccount(dataDir)}`], legacyKey);
    // 旧条目还在，退回旧版本也能继续使用
    assert.equal(entries[`${LEGACY_SERVICE}/${toKeychainAccount(legacyDataDir)}`], legacyKey);
  });

  it('已有新密钥时不受旧条目影响；全新安装会生成新的', async () => {
    const currentKey = Buffer.alloc(32, 9).toString('base64');
    const upgraded = createMemoryKeychain({
      [`${LEGACY_SERVICE}/${toKeychainAccount(legacyDataDir)}`]: legacyKey,
      [`${APP_ID}/${toKeychainAccount(dataDir)}`]: currentKey,
    });
    assert.equal(await loadKey(upgraded.keychain), currentKey);

    const fresh = createMemoryKeychain();
    const generatedKey = await loadKey(fresh.keychain);
    assert.equal(Buffer.from(generatedKey, 'base64').length, 32);
    assert.equal(await loadKey(fresh.keychain), generatedKey);
  });
});

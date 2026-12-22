import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { APP_ID, DEFAULT_DATA_DIR_NAME } from '../../src/config/app-config.ts';
import { getLegacyDataDir, listLegacyKeychainLocations, toKeychainAccount } from '../../src/storage/legacy-installation.ts';
import { removeLocalData } from '../../src/storage/local-data-removal.ts';
import { createMemoryKeychain } from '../support/memory-keychain.ts';

const OWNED_FILES = ['mail.db', 'mail.db-wal', 'mail.db-shm', 'chisu.db', 'master.key'];
const OWNED_DIRECTORIES = ['logs', 'window-profile', 'draft-attachments', 'pending-sent-copies'];
const STORED_KEY = 'stored-key';

let homeDir = '';
let dataDir = '';

beforeEach(() => {
  homeDir = mkdtempSync(path.join(tmpdir(), 'volant-removal-'));
  dataDir = path.join(homeDir, DEFAULT_DATA_DIR_NAME);
  mkdirSync(dataDir);
  for (const fileName of OWNED_FILES) {
    writeFileSync(path.join(dataDir, fileName), '');
  }
  for (const directoryName of OWNED_DIRECTORIES) {
    mkdirSync(path.join(dataDir, directoryName, 'nested'), { recursive: true });
    writeFileSync(path.join(dataDir, directoryName, 'nested', 'content'), '');
  }
});
afterEach(() => rmSync(homeDir, { recursive: true, force: true, maxRetries: 5 }));

function createFilledKeychain() {
  const locations = [{ service: APP_ID, account: toKeychainAccount(dataDir) }, ...listLegacyKeychainLocations(dataDir)];
  const entries = Object.fromEntries(locations.map(({ service, account }) => [`${service}/${account}`, STORED_KEY]));
  return createMemoryKeychain({ ...entries, 'another-app/user': STORED_KEY });
}

describe('卸载时清空本机数据', () => {
  it('删除全部数据与主密钥，不碰其他程序的凭据', async () => {
    const { keychain, entries } = createFilledKeychain();
    await removeLocalData(dataDir, async () => keychain);
    assert.equal(existsSync(dataDir), false);
    assert.deepEqual(entries, { 'another-app/user': STORED_KEY });
  });

  it('数据目录里不是 Volant Mail 创建的文件原样保留', async () => {
    writeFileSync(path.join(dataDir, '我的合同.docx'), '');
    mkdirSync(path.join(dataDir, '照片'));
    await removeLocalData(dataDir, async () => createMemoryKeychain().keychain);
    assert.deepEqual(readdirSync(dataDir).toSorted(), ['我的合同.docx', '照片'].toSorted());
  });

  it('更名前的数据还没有搬过来时，保留它要用的密钥', async () => {
    mkdirSync(getLegacyDataDir(dataDir));
    const { keychain, entries } = createFilledKeychain();
    await removeLocalData(dataDir, async () => keychain);
    assert.equal(entries[`${APP_ID}/${toKeychainAccount(dataDir)}`], undefined);
    assert.equal(entries[`chisu-mail/${toKeychainAccount(getLegacyDataDir(dataDir))}`], STORED_KEY);
    assert.equal(existsSync(getLegacyDataDir(dataDir)), true);
  });

  it('系统钥匙串不可用，或数据目录并不存在时，照常完成', async () => {
    await removeLocalData(dataDir, () => Promise.reject(new Error('没有可用的钥匙串')));
    assert.equal(existsSync(dataDir), false);
    await removeLocalData(dataDir, async () => createMemoryKeychain().keychain);
  });
});

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { APP_ID, type KeyStorage } from '../config/app-config.ts';
import { DATA_LAYOUT } from '../storage/data-layout.ts';
import { getLegacyDataDir, listLegacyKeychainLocations, toKeychainAccount, type KeychainLocation } from '../storage/legacy-installation.ts';
import type { Logger } from '../utils/logger.ts';
import { MASTER_KEY_LENGTH } from './credential-vault.ts';

export interface MasterKey {
  key: Buffer;
  storage: KeyStorage;
}

/** 系统钥匙串的最小接口，便于测试时替换，不触碰真实的凭据 */
export interface Keychain {
  read: (location: KeychainLocation) => string | null;
  write: (location: KeychainLocation, secret: string) => void;
  /** 条目不存在时什么也不做 */
  remove: (location: KeychainLocation) => void;
}

interface MasterKeyOptions {
  dataDir: string;
  keyStorage: KeyStorage;
  logger: Logger;
  openKeychain?: () => Promise<Keychain>;
}

async function openSystemKeychain(): Promise<Keychain> {
  const { Entry } = await import('@napi-rs/keyring');
  return {
    read: ({ service, account }) => new Entry(service, account).getPassword(),
    write: ({ service, account }, secret) => new Entry(service, account).setPassword(secret),
    remove: ({ service, account }) => void new Entry(service, account).deletePassword(),
  };
}

function decodeKey(encoded: string | null): Buffer | null {
  const key = encoded ? Buffer.from(encoded.trim(), 'base64') : null;
  return key?.length === MASTER_KEY_LENGTH ? key : null;
}

function readKeyFile(filePath: string): Buffer | null {
  try {
    return decodeKey(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function loadFromFile(filePath: string): MasterKey {
  const existingKey = readKeyFile(filePath);
  if (existingKey) {
    return { key: existingKey, storage: 'local-file' };
  }
  const key = randomBytes(MASTER_KEY_LENGTH);
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, key.toString('base64'), { mode: 0o600 });
  return { key, storage: 'local-file' };
}

function getKeychainLocation(dataDir: string): KeychainLocation {
  return { service: APP_ID, account: toKeychainAccount(dataDir) };
}

function loadFromKeychain(keychain: Keychain, dataDir: string): MasterKey {
  const readKey = (location: KeychainLocation): Buffer | null => decodeKey(keychain.read(location));
  const current = getKeychainLocation(dataDir);
  const existingKey = readKey(current);
  if (existingKey) {
    return { key: existingKey, storage: 'system-keychain' };
  }
  // 换名或搬迁目录之后要接着用原来的密钥，否则已保存的授权码会全部失效。旧条目保留不删，便于退回旧版本
  const legacyKey = listLegacyKeychainLocations(dataDir).reduce<Buffer | null>((found, location) => found ?? readKey(location), null);
  const key = legacyKey ?? randomBytes(MASTER_KEY_LENGTH);
  keychain.write(current, key.toString('base64'));
  return { key, storage: 'system-keychain' };
}

/**
 * 主密钥优先存放在系统钥匙串（Windows 凭据管理器 / macOS Keychain / Secret Service），
 * 与数据库分开保存；系统钥匙串不可用时才退回到仅当前用户可读的本地文件。
 */
export async function loadMasterKey({ dataDir, keyStorage, logger, openKeychain = openSystemKeychain }: MasterKeyOptions): Promise<MasterKey> {
  const keyFilePath = path.join(dataDir, DATA_LAYOUT.masterKeyFile);
  const existingFileKey = readKeyFile(keyFilePath);
  // 曾经退回过文件存储时必须继续使用同一把密钥，否则已保存的授权码会全部失效
  if (keyStorage === 'local-file' || existingFileKey) {
    return loadFromFile(keyFilePath);
  }
  try {
    return loadFromKeychain(await openKeychain(), dataDir);
  } catch (error) {
    logger.warn({ err: error }, '系统钥匙串不可用，主密钥改为保存在本地文件');
    return loadFromFile(keyFilePath);
  }
}

/** 清空本机数据时调用。以文件形式保存的密钥会随数据目录一起删除，这里只处理系统钥匙串 */
export async function removeMasterKey(dataDir: string, openKeychain: () => Promise<Keychain> = openSystemKeychain): Promise<void> {
  // 旧数据目录还在时，里面的授权码仍要靠旧条目解开
  const legacyLocations = existsSync(getLegacyDataDir(dataDir)) ? [] : listLegacyKeychainLocations(dataDir);
  try {
    const keychain = await openKeychain();
    for (const location of [getKeychainLocation(dataDir), ...legacyLocations]) {
      keychain.remove(location);
    }
  } catch {
    // 系统钥匙串不可用，说明密钥从来没有存进去过
  }
}

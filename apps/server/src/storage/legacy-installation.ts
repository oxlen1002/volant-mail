import { createHash } from 'node:crypto';
import { existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { APP_ID, DEFAULT_DATA_DIR_NAME } from '../config/app-config.ts';

/**
 * 程序更名前（尺素 / chisu-mail）使用的标识。
 * 只用来找回旧版本留下的账户与邮件，新代码不应引用。
 */
const LEGACY = {
  dataDirName: '.chisu-mail',
  databaseFileName: 'chisu.db',
  keychainService: 'chisu-mail',
} as const;

/** 旧数据库被占用时会原地继续使用，因此清空数据时也要找这个文件 */
export const LEGACY_DATABASE_FILE = LEGACY.databaseFileName;

export interface KeychainLocation {
  service: string;
  account: string;
}

/** 不同数据目录使用各自的主密钥，互不覆盖 */
export function toKeychainAccount(dataDir: string): string {
  const profileId = createHash('sha256').update(dataDir.toLowerCase()).digest('hex').slice(0, 16);
  return `master-key-${profileId}`;
}

export function getLegacyDataDir(dataDir: string): string {
  return path.join(path.dirname(dataDir), LEGACY.dataDirName);
}

/**
 * 更名后第一次启动时把旧数据目录整体搬到新位置，返回本次应当使用的目录。
 * 旧版本仍在运行时目录被占用，搬不动就原地继续使用，下次启动再搬，任何情况下都不会丢下旧数据另起炉灶。
 * 用户自己指定的目录不受影响。
 */
export function adoptLegacyDataDir(dataDir: string): string {
  const legacyDataDir = getLegacyDataDir(dataDir);
  const isDefaultDir = path.basename(dataDir) === DEFAULT_DATA_DIR_NAME;
  if (!isDefaultDir || existsSync(dataDir) || !existsSync(legacyDataDir)) {
    return dataDir;
  }
  try {
    renameSync(legacyDataDir, dataDir);
    return dataDir;
  } catch {
    return legacyDataDir;
  }
}

/** 数据库沿用旧文件名时改成新的；返回本次应当打开的文件 */
export function adoptLegacyDatabase(databasePath: string): string {
  const legacyPath = path.join(path.dirname(databasePath), LEGACY.databaseFileName);
  if (existsSync(databasePath) || !existsSync(legacyPath)) {
    return databasePath;
  }
  try {
    // 先把预写日志并入主文件，关闭后只剩一个文件需要改名，不会出现主文件与日志对不上的中间状态
    const connection = new DatabaseSync(legacyPath);
    connection.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
    connection.close();
    renameSync(legacyPath, databasePath);
    return databasePath;
  } catch {
    return legacyPath;
  }
}

/** 主密钥以前可能存放的位置：旧程序名，或者目录搬迁之前的路径 */
export function listLegacyKeychainLocations(dataDir: string): KeychainLocation[] {
  const accounts = [toKeychainAccount(dataDir), toKeychainAccount(getLegacyDataDir(dataDir))];
  return [LEGACY.keychainService, APP_ID].flatMap((service) => accounts.map((account) => ({ service, account })));
}

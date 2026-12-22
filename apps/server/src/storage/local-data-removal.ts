import { rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { type Keychain, removeMasterKey } from '../security/master-key-store.ts';
import { DATA_LAYOUT, DATABASE_COMPANION_SUFFIXES } from './data-layout.ts';
import { LEGACY_DATABASE_FILE } from './legacy-installation.ts';

/** 杀毒软件或索引服务可能正在读取刚关闭的文件 */
const REMOVAL_RETRY = { maxRetries: 10, retryDelay: 200 } as const;

function listOwnedEntries(): string[] {
  const databaseFiles = [DATA_LAYOUT.databaseFile, LEGACY_DATABASE_FILE].flatMap((fileName) =>
    ['', ...DATABASE_COMPANION_SUFFIXES].map((suffix) => `${fileName}${suffix}`),
  );
  return [...Object.values(DATA_LAYOUT), ...databaseFiles];
}

/**
 * 卸载时由用户选择：清空这台电脑上的账户、邮件与草稿，服务器上的邮件不受影响。调用前服务与窗口必须都已关闭。
 * 只删除自己创建的内容，不直接删除整个目录：数据目录可以由用户指定，里面也许还有别的文件。
 */
export async function removeLocalData(dataDir: string, openKeychain?: () => Promise<Keychain>): Promise<void> {
  // 先删密钥：之后即使有文件没删掉，里面的授权码也已经无法解开
  await removeMasterKey(dataDir, openKeychain);
  for (const entry of listOwnedEntries()) {
    await rm(path.join(dataDir, entry), { recursive: true, force: true, ...REMOVAL_RETRY });
  }
  // 目录里还有别的文件时会失败，保留即可
  await rmdir(dataDir).catch(() => undefined);
}

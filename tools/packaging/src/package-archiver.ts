import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { compileCSharp } from './csharp-compiler.ts';
import { CACHE_DIR, NATIVE_SOURCE_DIR } from './packaging-paths.ts';

const DIGEST_LENGTH = 12;
/** 归档的写入与读取用同一份代码，打包时与成品里各编译一次 */
const ARCHIVE_SOURCES = ['PackageArchive.cs', 'SystemCompression.cs'].map((fileName) => path.join(NATIVE_SOURCE_DIR, 'archive', fileName));

async function digestFiles(filePaths: string[], rootDir: string): Promise<string> {
  const hash = createHash('sha256');
  for (const filePath of filePaths.toSorted()) {
    hash.update(path.relative(rootDir, filePath)).update('\0').update(await readFile(filePath));
  }
  return hash.digest('hex').slice(0, DIGEST_LENGTH);
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
}

export interface PackageArchive {
  path: string;
  /** 解开后的目录名，由名称、版本与内容摘要组成：内容不变就沿用已解开的文件，一变就使用新目录 */
  directoryName: string;
}

export interface PackageArchiver {
  archive: (sourceDir: string, packageName: string) => Promise<PackageArchive>;
  /** 与 archive 相同，但保留结果。用于压缩很慢又几乎不变的运行环境 */
  archiveWithCache: (sourceDir: string, packageName: string) => Promise<PackageArchive>;
}

export async function createPackageArchiver(workDir: string): Promise<PackageArchiver> {
  const packerPath = path.join(workDir, 'packer.exe');
  await compileCSharp({
    sources: [path.join(NATIVE_SOURCE_DIR, 'packer', 'Program.cs'), ...ARCHIVE_SOURCES],
    outputPath: packerPath,
    kind: 'console',
  });

  async function resolveDirectoryName(sourceDir: string, packageName: string): Promise<string> {
    return `${packageName}-${await digestFiles(await listFiles(sourceDir), sourceDir)}`;
  }

  async function pack(sourceDir: string, directoryName: string, archivePath: string): Promise<void> {
    await promisify(execFile)(packerPath, [sourceDir, directoryName, archivePath], { windowsHide: true });
  }

  return {
    archive: async (sourceDir, packageName) => {
      const directoryName = await resolveDirectoryName(sourceDir, packageName);
      const archivePath = path.join(workDir, `${directoryName}.pack`);
      await pack(sourceDir, directoryName, archivePath);
      return { path: archivePath, directoryName };
    },
    archiveWithCache: async (sourceDir, packageName) => {
      const directoryName = await resolveDirectoryName(sourceDir, packageName);
      const formatDigest = await digestFiles(ARCHIVE_SOURCES, NATIVE_SOURCE_DIR);
      const cachePath = path.join(CACHE_DIR, `${directoryName}.${formatDigest}.pack`);
      const isCached = await stat(cachePath).then(() => true, () => false);
      if (!isCached) {
        await mkdir(CACHE_DIR, { recursive: true });
        // 写完再改名，中途取消不会留下不完整的缓存
        await pack(sourceDir, directoryName, `${cachePath}.partial`);
        await rename(`${cachePath}.partial`, cachePath);
      }
      return { path: cachePath, directoryName };
    },
  };
}

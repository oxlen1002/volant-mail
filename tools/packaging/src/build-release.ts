import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { APP_VERSION } from '../../../apps/server/src/config/app-config.ts';
import { bundleApplication } from './bundle-application.ts';
import { compileReleasePrograms, type ReleasePaths } from './native-programs.ts';
import { createPackageArchiver } from './package-archiver.ts';
import { DEFAULT_OUTPUT_DIR, LICENSE_FILE, PACKAGED_LICENSE_NAME, PACKAGED_NOTICES_NAME } from './packaging-paths.ts';
import { composeThirdPartyNotices } from './third-party-notices.ts';
import { verifyPortableEdition } from './verification/verify-portable-edition.ts';
import { verifySetup } from './verification/verify-setup.ts';

/**
 * 生成安装包与免安装的单文件 exe，并对两种成品各做一次完整自检。
 * 用法：npm run package [-- --output=<目录>] [-- --offline]
 */
interface PackagingOptions {
  outputDir: string;
  /** 不联网：Node.js 的许可只附链接，仅适合自己使用 */
  isOffline: boolean;
}

async function buildRelease({ outputDir, isOffline }: PackagingOptions): Promise<ReleasePaths> {
  const workDir = await mkdtemp(path.join(tmpdir(), 'volant-packaging-'));
  const runtimeDir = path.join(workDir, 'runtime');
  const applicationDir = path.join(workDir, 'application');
  const outputPaths = {
    portable: path.join(outputDir, `${PRODUCT_NAME}.exe`),
    setup: path.join(outputDir, `${PRODUCT_NAME} Setup.exe`),
  };
  try {
    console.log('正在构建界面与服务…');
    const modules = await bundleApplication(applicationDir);
    await copyFile(LICENSE_FILE, path.join(applicationDir, PACKAGED_LICENSE_NAME));
    await writeFile(path.join(applicationDir, PACKAGED_NOTICES_NAME), await composeThirdPartyNotices(modules, { isOffline }));

    console.log('正在压缩（运行环境首次约需 40 秒，之后使用缓存）…');
    await mkdir(runtimeDir);
    // 原样放入，不改名也不改内容，保留 Node.js 官方的数字签名
    await copyFile(process.execPath, path.join(runtimeDir, 'node.exe'));
    const archiver = await createPackageArchiver(workDir);
    const [runtime, application] = await Promise.all([
      archiver.archiveWithCache(runtimeDir, `runtime-${process.versions.node}`),
      archiver.archive(applicationDir, `application-${APP_VERSION}`),
    ]);

    console.log('正在生成安装包与免安装版…');
    await mkdir(outputDir, { recursive: true });
    await compileReleasePrograms({ version: APP_VERSION, runtime, application }, outputPaths, workDir);
    return outputPaths;
  } finally {
    await rm(workDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

function formatMegabytes(sizeBytes: number): string {
  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
}

async function describeFile(filePath: string, details: string[]): Promise<string> {
  const content = await readFile(filePath);
  return [filePath, `大小      ${formatMegabytes(content.length)}`, ...details, `SHA-256   ${createHash('sha256').update(content).digest('hex')}`].join('\n');
}

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('目前只能在 64 位 Windows 上打包');
}
const { values } = parseArgs({ options: { output: { type: 'string' }, offline: { type: 'boolean', default: false } } });
const release = await buildRelease({ outputDir: path.resolve(values.output ?? DEFAULT_OUTPUT_DIR), isOffline: values.offline });
console.log('正在自检免安装版…');
const portable = await verifyPortableEdition(release.portable);
console.log('正在自检安装包…');
const setup = await verifySetup(release.setup);
const descriptions = await Promise.all([
  describeFile(release.setup, [`安装      ${setup.installMs} 毫秒，占用 ${formatMegabytes(setup.installedBytes)}`, `启动      ${setup.launchMs} 毫秒`]),
  describeFile(release.portable, [`首次启动  ${portable.firstLaunchMs} 毫秒，占用 ${formatMegabytes(portable.unpackedBytes)}`, `之后启动  ${portable.laterLaunchMs} 毫秒`]),
]);
console.log(`\n${descriptions.join('\n\n')}`);

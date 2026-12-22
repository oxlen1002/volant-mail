import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { CACHE_DIR } from './packaging-paths.ts';

const DOWNLOAD_TIMEOUT_MS = 20_000;
const SECTION_SEPARATOR = `\n\n${'='.repeat(78)}\n`;
const LICENSE_FILE_PATTERN = /^(licen[cs]e|copying|notice)([.-].*)?$/i;
/** 匹配路径里最后一层 node_modules 之后的包名，兼容带作用域的包 */
const PACKAGE_DIRECTORY_PATTERN = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/;

interface PackageManifest {
  name: string;
  version: string;
  license?: string;
  homepage?: string;
}

function listPackageDirectories(modules: string[]): string[] {
  const directories = modules.map((moduleId) => PACKAGE_DIRECTORY_PATTERN.exec(moduleId)?.[1]);
  return [...new Set(directories.filter((directory) => directory !== undefined))].map((directory) => directory.replace(/^\0/, ''));
}

async function describePackage(directory: string): Promise<{ title: string; text: string }> {
  const manifest = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8')) as PackageManifest;
  const licenseFiles = (await readdir(directory)).filter((fileName) => LICENSE_FILE_PATTERN.test(fileName));
  const texts = await Promise.all(licenseFiles.map((fileName) => readFile(path.join(directory, fileName), 'utf8')));
  return {
    title: `${manifest.name} ${manifest.version} · ${manifest.license ?? '许可见下文'}`,
    text: texts.length > 0 ? texts.map((text) => text.trim()).join('\n\n') : `包内没有附带许可文件，见 ${manifest.homepage ?? `https://www.npmjs.com/package/${manifest.name}`}`,
  };
}

/** Node.js 的安装目录里没有许可文件，按版本从官方仓库取得并缓存 */
async function loadRuntimeLicense(isOffline: boolean): Promise<string> {
  const licenseUrl = `https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`;
  const cachePath = path.join(CACHE_DIR, `node-${process.version}-license.txt`);
  if (existsSync(cachePath)) {
    return readFile(cachePath, 'utf8');
  }
  if (isOffline) {
    return `Node.js 及其内置组件的完整许可：${licenseUrl}`;
  }
  try {
    const response = await fetch(licenseUrl, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok) {
      throw new Error(`服务器返回 ${response.status}`);
    }
    const license = await response.text();
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cachePath, license);
    return license;
  } catch (error) {
    throw new Error(`没能取得 Node.js 的许可文本（${licenseUrl}）。请检查网络后重试；仅供自己使用时可以加上 --offline，只附链接`, { cause: error });
  }
}

/** 汇总成品里用到的开源软件与各自的许可全文。分发时必须随附，否则不符合多数许可的要求 */
export async function composeThirdPartyNotices(modules: string[], { isOffline }: { isOffline: boolean }): Promise<string> {
  const descriptions = await Promise.all(listPackageDirectories(modules).map(describePackage));
  // 同一个包可能装在多个位置，同名同版本只保留一份
  const packages = [...new Map(descriptions.map((description) => [description.title, description])).values()];
  packages.sort((left, right) => left.title.localeCompare(right.title, 'en'));
  const sections = [{ title: `Node.js ${process.version} · MIT 及内置组件各自的许可`, text: await loadRuntimeLicense(isOffline) }, ...packages];
  return [`${PRODUCT_NAME} 使用了以下开源软件，感谢它们的作者。`, ...sections.map(({ title, text }) => `${title}\n\n${text.trim()}`)].join(SECTION_SEPARATOR);
}

import { copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle, type RolldownOutput } from 'rolldown';
import { build as buildWeb } from 'vite';
import { PROJECT_DIR, SERVER_ENTRY, WEB_DIR } from './packaging-paths.ts';

const KEYRING_PACKAGE = '@napi-rs/keyring';
const KEYRING_NATIVE_PACKAGE = '@napi-rs/keyring-win32-x64-msvc';
const PACKAGED_KEYRING_ENTRY = fileURLToPath(new URL('packaged-keyring.ts', import.meta.url));

/** 实际进入成品的源文件，用来整理第三方许可 */
function listModules({ output }: RolldownOutput): string[] {
  return output.flatMap((item) => (item.type === 'chunk' ? Object.keys(item.modules) : []));
}

/** 直接构建到指定目录，不影响正在使用的 apps/web/dist */
async function bundleWeb(outputDir: string): Promise<string[]> {
  const result = await buildWeb({ root: WEB_DIR, logLevel: 'warn', build: { outDir: outputDir, emptyOutDir: true } });
  if (!('output' in result)) {
    throw new Error('界面构建没有返回预期的结果');
  }
  return listModules(result);
}

/**
 * 把后端与全部依赖合并成少数几个文件：省去上千个小文件的解压与读取，启动也更快。
 * 按需加载的 Claude SDK 仍是单独的一块，用不到时不占内存。
 */
async function bundleServer(outputDir: string): Promise<string[]> {
  const result = await bundle({
    cwd: PROJECT_DIR,
    input: { main: SERVER_ENTRY },
    platform: 'node',
    logLevel: 'warn',
    resolve: { alias: { [KEYRING_PACKAGE]: PACKAGED_KEYRING_ENTRY } },
    output: {
      dir: outputDir,
      format: 'esm',
      minify: true,
      // 许可声明统一收录在单独的文件里
      comments: false,
      entryFileNames: '[name].js',
      // 平铺在同一层，原生模块才能以固定的相对路径加载
      chunkFileNames: '[name]-[hash].js',
    },
  });
  const nativeModule = createRequire(SERVER_ENTRY).resolve(KEYRING_NATIVE_PACKAGE);
  await copyFile(nativeModule, path.join(outputDir, 'keyring.node'));
  return [...listModules(result), nativeModule];
}

/** 生成成品里的 web 与 server 两个目录，返回其中用到的全部源文件 */
export async function bundleApplication(applicationDir: string): Promise<string[]> {
  const modules = await Promise.all([bundleWeb(path.join(applicationDir, 'web')), bundleServer(path.join(applicationDir, 'server'))]);
  return modules.flat();
}

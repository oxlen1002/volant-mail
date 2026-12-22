import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

/** 执行一项检查并报告结果；失败时指出是哪一项 */
export async function check<TResult>(description: string, run: () => Promise<TResult>): Promise<TResult> {
  try {
    const result = await run();
    console.log(`  通过  ${description}`);
    return result;
  } catch (error) {
    throw new Error(`成品自检未通过：${description}`, { cause: error });
  }
}

export async function measureMs(run: () => Promise<unknown>): Promise<number> {
  const startedAt = performance.now();
  await run();
  return Math.round(performance.now() - startedAt);
}

export async function measureDirectoryBytes(directory: string): Promise<number> {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  const files = await Promise.all(entries.filter((entry) => entry.isFile()).map((entry) => stat(path.join(entry.parentPath, entry.name))));
  return files.reduce((total, { size }) => total + size, 0);
}

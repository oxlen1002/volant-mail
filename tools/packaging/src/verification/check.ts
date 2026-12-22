import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const CHECK_INTERVAL_MS = 100;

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

/** 反复查看，直到条件成立；一直等不到时说明等的是什么 */
export async function waitUntil(isSatisfied: () => Promise<boolean>, description: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await isSatisfied())) {
    if (Date.now() > deadline) {
      throw new Error(`等待超时：${description}`);
    }
    await delay(CHECK_INTERVAL_MS);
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

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { startIndependentProcess } from '../../src/desktop/independent-process.ts';

const MODULE_URL = new URL('../../src/desktop/independent-process.ts', import.meta.url).href;
/** 足够让启动它的进程先退出 */
const CHILD_WORK_MS = 600;
const COMPLETION_TIMEOUT_MS = 10_000;

describe('独立启动的程序', () => {
  let workDir: string;

  beforeEach(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'volant-independent-'));
  });

  afterEach(() => rm(workDir, { recursive: true, force: true, maxRetries: 5 }));

  /** 重复双击图标时，后来的进程打开窗口就退出；窗口若随它一起结束，用户会觉得点了没反应 */
  it('启动它的进程退出之后继续运行', async () => {
    const completionMarker = path.join(workDir, 'completed');
    const childScript = `setTimeout(() => require('node:fs').writeFileSync(${JSON.stringify(completionMarker)}, ''), ${CHILD_WORK_MS})`;
    const parentScript = `
      const { startIndependentProcess } = await import(${JSON.stringify(MODULE_URL)});
      await startIndependentProcess(process.execPath, ['-e', ${JSON.stringify(childScript)}]);
    `;
    await promisify(execFile)(process.execPath, ['--input-type=module', '-e', parentScript]);
    assert.equal(existsSync(completionMarker), false, '启动它的进程应当先退出，否则这项测试没有意义');

    const deadline = Date.now() + COMPLETION_TIMEOUT_MS;
    while (!existsSync(completionMarker) && Date.now() < deadline) {
      await delay(50);
    }
    assert.equal(existsSync(completionMarker), true);
  });

  it('程序不存在时报告失败，调用方可以换别的办法', async () => {
    await assert.rejects(startIndependentProcess(path.join(workDir, 'absent.exe'), []), { code: 'ENOENT' });
  });
});

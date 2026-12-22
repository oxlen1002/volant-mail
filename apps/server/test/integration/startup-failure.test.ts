import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const MAIN_SCRIPT = fileURLToPath(new URL('../../src/main.ts', import.meta.url));

/** 用户看到的只有这段输出，必须是一句能看懂的话，不能是堆栈或源码 */
describe('启动失败的提示', () => {
  let dataDir: string;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'volant-startup-'));
  });

  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });

  function run(environment: NodeJS.ProcessEnv = {}): Promise<{ exitCode: number | null; errorOutput: string }> {
    return new Promise((resolve, reject) => {
      const service = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN_SCRIPT, '--no-window'], {
        stdio: ['ignore', 'ignore', 'pipe'],
        timeout: 20_000,
        env: { ...process.env, VOLANT_DATA_DIR: dataDir, VOLANT_KEY_STORAGE: 'local-file', VOLANT_PORT: '0', ...environment },
      });
      let errorOutput = '';
      service.stderr.on('data', (data: Buffer) => {
        errorOutput += data.toString('utf8');
      });
      service.once('error', reject);
      service.once('close', (exitCode) => resolve({ exitCode, errorOutput: errorOutput.trim() }));
    });
  }

  it('配置有误时说明是哪一项', async () => {
    assert.deepEqual(await run({ VOLANT_PORT: 'not-a-port' }), { exitCode: 1, errorOutput: 'VOLANT_PORT 不是有效端口：not-a-port' });
  });

  it('数据来自更新的版本时提示升级，并把完整错误写进日志', async () => {
    const database = new DatabaseSync(path.join(dataDir, 'mail.db'));
    database.exec('PRAGMA user_version = 9999');
    database.close();
    assert.deepEqual(await run(), { exitCode: 1, errorOutput: '数据库由更新版本的 Volant Mail 创建，请升级程序后再打开' });
    assert.match(await readFile(path.join(dataDir, 'logs', 'volant.log'), 'utf8'), /启动失败[\s\S]*applyMigrations|applyMigrations[\s\S]*启动失败/);
  });
});

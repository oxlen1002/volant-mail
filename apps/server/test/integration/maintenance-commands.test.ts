import assert from 'node:assert/strict';
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const MAIN_SCRIPT = fileURLToPath(new URL('../../src/main.ts', import.meta.url));
const NODE_ARGUMENTS = ['--disable-warning=ExperimentalWarning', MAIN_SCRIPT];

/** 安装包更新与卸载时用到的两个命令，与真实情况一样由另一个进程发起 */
describe('安装包使用的维护命令', () => {
  let homeDir: string;
  let dataDir: string;
  let environment: NodeJS.ProcessEnv;
  let service: ChildProcess | null;

  beforeEach(async () => {
    homeDir = await mkdtemp(path.join(tmpdir(), 'volant-maintenance-'));
    dataDir = path.join(homeDir, 'mail-data');
    environment = { ...process.env, VOLANT_DATA_DIR: dataDir, VOLANT_KEY_STORAGE: 'local-file', VOLANT_PORT: '0' };
    service = null;
  });

  afterEach(async () => {
    service?.kill();
    await rm(homeDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  async function startService(): Promise<ChildProcess> {
    service = spawn(process.execPath, [...NODE_ARGUMENTS, '--no-window'], { stdio: ['ignore', 'pipe', 'inherit'], env: environment });
    await once(service.stdout as NodeJS.ReadableStream, 'data');
    return service;
  }

  async function runCommand(command: string): Promise<void> {
    await promisify(execFile)(process.execPath, [...NODE_ARGUMENTS, command], { env: environment, timeout: 20_000 });
  }

  it('--quit 等正在运行的服务正常退出后才返回，数据保持不变', async () => {
    const runningService = await startService();
    const exited = once(runningService, 'exit');
    await runCommand('--quit');
    assert.deepEqual(await exited, [0, null]);
    assert.equal(existsSync(path.join(dataDir, 'mail.db')), true);
  });

  it('--quit 在没有服务运行时立即成功，也不会创建数据目录', async () => {
    await runCommand('--quit');
    assert.equal(existsSync(dataDir), false);
  });

  it('--remove-data 先让服务退出，再清空数据', async () => {
    const exited = once(await startService(), 'exit');
    await runCommand('--remove-data');
    assert.deepEqual(await exited, [0, null]);
    assert.equal(existsSync(dataDir), false);
  });

  it('--remove-data 在窗口仍然开着时不删除任何内容，并说明原因', async () => {
    const profileDir = path.join(dataDir, 'window-profile');
    await mkdir(profileDir, { recursive: true });
    await writeFile(path.join(profileDir, 'lockfile'), '');
    await writeFile(path.join(dataDir, 'mail.db'), '');
    await assert.rejects(runCommand('--remove-data'), ({ stderr }: { stderr: string }) => stderr.trim() === '还有函达的窗口没有关闭，请关闭后再试');
    assert.equal(existsSync(path.join(dataDir, 'mail.db')), true);
  });
});

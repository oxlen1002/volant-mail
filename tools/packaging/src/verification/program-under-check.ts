import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { IsolatedWorkspace } from './isolated-workspace.ts';
import { runPowerShell } from './powershell.ts';

const LAUNCH_TIMEOUT_MS = 90_000;
const WINDOW_TIMEOUT_MS = 20_000;
const CHECK_INTERVAL_MS = 100;
const LAUNCH_URL_PATTERN = /http:\/\/\S+(?=\r?\n)/;
/** 只列出从指定目录启动的 Node.js，不会碰到用户自己正在运行的程序 */
const LIST_SERVICES_SCRIPT = `
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($env:PROGRAM_DIRECTORY, 'OrdinalIgnoreCase') } |
  ForEach-Object { $_.ProcessId }`;
/** 经由系统外壳打开，与在资源管理器里双击相同，程序与快捷方式都适用 */
const DOUBLE_CLICK_SCRIPT = 'Start-Process -FilePath $env:TARGET_PATH';

interface ProgramLocation {
  launcherPath: string;
  /** 用户平时双击的文件：exe 自己，或者桌面上的快捷方式 */
  doubleClickPath: string;
  /** 解开后的各个版本所在的目录 */
  programDir: string;
}

/** 隔离环境里的一份函达，可能来自免安装版，也可能来自安装包 */
export class ProgramUnderCheck {
  readonly programDir: string;
  readonly #location: ProgramLocation;
  readonly #workspace: IsolatedWorkspace;

  constructor(location: ProgramLocation, workspace: IsolatedWorkspace) {
    this.programDir = location.programDir;
    this.#location = location;
    this.#workspace = workspace;
  }

  async findPackageDir(packageName: string): Promise<string> {
    const directory = (await readdir(this.programDir)).find((name) => name.startsWith(`${packageName}-`));
    if (!directory) {
      throw new Error(`没有找到 ${packageName} 目录`);
    }
    return path.join(this.programDir, directory);
  }

  /** 只启动服务，返回入口地址。只等地址，不等输出关闭：后台服务会一直持有这个输出 */
  launch(): Promise<string> {
    return new Promise((resolve, reject) => {
      const launcher = spawn(this.#location.launcherPath, ['--no-window'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: LAUNCH_TIMEOUT_MS,
        env: { ...process.env, ...this.#workspace.environment },
      });
      let output = '';
      let errorOutput = '';
      launcher.stdout.on('data', (data: Buffer) => {
        output += data.toString('utf8');
        const launchUrl = LAUNCH_URL_PATTERN.exec(output)?.[0];
        if (launchUrl) {
          resolve(launchUrl);
        }
      });
      launcher.stderr.on('data', (data: Buffer) => {
        errorOutput += data.toString('utf8');
      });
      launcher.once('error', reject);
      launcher.once('exit', (exitCode) => {
        if (exitCode !== 0) {
          reject(new Error(`exe 退出（${exitCode}）\n${errorOutput}`));
        }
      });
    });
  }

  /** 像用户那样双击，等窗口出现后返回它打开的地址 */
  async doubleClick(): Promise<string> {
    const openedCount = (await this.#workspace.listOpenedWindows()).length;
    await runPowerShell(DOUBLE_CLICK_SCRIPT, { ...this.#workspace.environment, TARGET_PATH: this.#location.doubleClickPath });
    const deadline = Date.now() + WINDOW_TIMEOUT_MS;
    for (;;) {
      const address = (await this.#workspace.listOpenedWindows())[openedCount];
      if (address) {
        return address;
      }
      if (Date.now() > deadline) {
        throw new Error('双击之后没有出现窗口');
      }
      await delay(CHECK_INTERVAL_MS);
    }
  }

  async isServiceRunning(): Promise<boolean> {
    return (await this.#listServices()).length > 0;
  }

  async stopService(): Promise<void> {
    let processIds = await this.#listServices();
    for (const processId of processIds) {
      process.kill(processId);
    }
    while (processIds.length > 0) {
      await delay(CHECK_INTERVAL_MS);
      processIds = await this.#listServices();
    }
  }

  async #listServices(): Promise<number[]> {
    const processIds = await runPowerShell(LIST_SERVICES_SCRIPT, { PROGRAM_DIRECTORY: this.programDir });
    return processIds.split(/\s+/).filter(Boolean).map(Number);
  }
}

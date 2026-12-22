import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { withTimeout } from '../../../../apps/server/src/utils/async-control.ts';
import { waitUntil } from './check.ts';
import type { ApplicationWindow, WindowBounds } from './hidden-desktop.ts';
import type { IsolatedWorkspace } from './isolated-workspace.ts';
import { runPowerShell } from './powershell.ts';

const LAUNCH_TIMEOUT_MS = 90_000;
const WINDOW_TIMEOUT_MS = 20_000;
const EXIT_TIMEOUT_MS = 15_000;
const LAUNCH_URL_PATTERN = /http:\/\/\S+/;
/** 只列出由这份成品启动的进程，不会碰到用户自己正在运行的程序 */
const LIST_PROCESSES_SCRIPT = `
Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = '${PRODUCT_NAME}.exe'" |
  Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -eq $env:LAUNCHER_PATH -or $_.ExecutablePath.StartsWith("$env:PROGRAM_DIRECTORY\\", 'OrdinalIgnoreCase')) } |
  ForEach-Object { '{0}|{1}' -f $_.ProcessId, $_.ExecutablePath }`;
/** 经由系统外壳打开，与在资源管理器里双击相同，程序与快捷方式都适用 */
const DOUBLE_CLICK_ARGUMENTS = ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:TARGET_PATH'];

interface ProgramLocation {
  launcherPath: string;
  /** 用户平时双击的文件：exe 自己，或者桌面上的快捷方式 */
  doubleClickPath: string;
  /** 解开后的各个版本所在的目录 */
  programDir: string;
}

interface RunningProcess {
  processId: number;
  executablePath: string;
}

async function findLaunchUrl(output: Readable): Promise<string | null> {
  for await (const line of createInterface({ input: output })) {
    const launchUrl = LAUNCH_URL_PATTERN.exec(line)?.[0];
    if (launchUrl) {
      return launchUrl;
    }
  }
  return null;
}

/** 隔离环境里的一份成品，可能来自免安装版，也可能来自安装包 */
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

  /** 在后台启动，不打开窗口，返回入口地址；已经在运行时返回的是同一个。桌面程序会一直运行到服务退出，因此只等地址出现 */
  async launch(): Promise<string> {
    const launcher = this.#workspace.hiddenDesktop.start(this.#location.launcherPath, ['--no-window'], this.#workspace.environment);
    let errorOutput = '';
    launcher.stderr.on('data', (data: Buffer) => {
      errorOutput += data.toString('utf8');
    });
    const launchUrl = await withTimeout(findLaunchUrl(launcher.stdout), LAUNCH_TIMEOUT_MS, () => new Error('没有按时启动'));
    if (!launchUrl) {
      const [exitCode] = await once(launcher, 'close');
      throw new Error(`没有启动就退出了（${exitCode}）\n${errorOutput}`);
    }
    return launchUrl;
  }

  /** 像用户那样双击，等窗口出现并载入界面 */
  async doubleClick(): Promise<void> {
    const shell = this.#workspace.hiddenDesktop.start('powershell.exe', DOUBLE_CLICK_ARGUMENTS, {
      ...this.#workspace.environment,
      TARGET_PATH: this.#location.doubleClickPath,
    });
    const [exitCode] = await once(shell, 'exit');
    assert.equal(exitCode, 0, '系统外壳没能打开它');
    await waitUntil(async () => (await this.listWindows()).some(({ title }) => title.endsWith(PRODUCT_NAME)), '应用窗口出现', WINDOW_TIMEOUT_MS);
  }

  listWindows(): Promise<ApplicationWindow[]> {
    return this.#workspace.hiddenDesktop.listWindows();
  }

  async moveWindow(bounds: WindowBounds): Promise<void> {
    await this.#workspace.hiddenDesktop.moveWindows(bounds);
  }

  /** 与用户点关闭按钮相同，关掉之后才返回 */
  async closeWindow(): Promise<void> {
    await this.#workspace.hiddenDesktop.closeWindows();
    await waitUntil(async () => (await this.listWindows()).length === 0, '应用窗口关闭', WINDOW_TIMEOUT_MS);
  }

  /** 后来启动的桌面程序把事情转交给已在运行的那个之后，应当随即退出 */
  async waitForSingleLauncher(): Promise<void> {
    const { launcherPath } = this.#location;
    const countLaunchers = async (): Promise<number> => (await this.#listProcesses()).filter(({ executablePath }) => executablePath === launcherPath).length;
    await waitUntil(async () => (await countLaunchers()) === 1, '只剩一个桌面程序', EXIT_TIMEOUT_MS);
  }

  /** 像安装包那样请它退出。窗口、桌面程序与服务都要随之消失 */
  async quit(): Promise<void> {
    const [runtimeDir, applicationDir] = await Promise.all([this.findPackageDir('runtime'), this.findPackageDir('application')]);
    await promisify(execFile)(path.join(runtimeDir, 'node.exe'), [path.join(applicationDir, 'server', 'main.js'), '--quit'], {
      windowsHide: true,
      env: { ...process.env, ...this.#workspace.environment },
    });
    await this.waitForExit();
  }

  async waitForExit(): Promise<void> {
    await waitUntil(async () => (await this.#listProcesses()).length === 0, '桌面程序与服务退出', EXIT_TIMEOUT_MS);
    assert.deepEqual(await this.listWindows(), [], '退出后窗口还开着');
  }

  /** 自检中途失败时用来收尾，不等手头的事做完 */
  async terminate(): Promise<void> {
    await this.#workspace.hiddenDesktop.closeWindows();
    for (const { processId } of await this.#listProcesses()) {
      try {
        process.kill(processId);
      } catch {
        // 服务与桌面程序会随对方一起退出，轮到它时可能已经不在了
      }
    }
  }

  async #listProcesses(): Promise<RunningProcess[]> {
    const output = await runPowerShell(LIST_PROCESSES_SCRIPT, { PROGRAM_DIRECTORY: this.programDir, LAUNCHER_PATH: this.#location.launcherPath });
    return output
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [processId, executablePath = ''] = line.split('|');
        return { processId: Number(processId), executablePath };
      });
  }
}

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { APP_VERSION } from '../../../../apps/server/src/config/app-config.ts';
import { ApiClient } from '../../../../apps/server/test/support/api-client.ts';
import { check, measureDirectoryBytes, measureMs, waitUntil } from './check.ts';
import { IsolatedWorkspace } from './isolated-workspace.ts';
import { runPowerShell } from './powershell.ts';
import { ProgramUnderCheck } from './program-under-check.ts';
import { readShortcutTarget, retargetShortcut } from './shortcut-file.ts';
import { checkUsage, listAccounts } from './usage-check.ts';

const OUTDATED_PACKAGE = 'application-0.0.1-outdated';
const PERSONAL_FILE = '我自己的文件.txt';
/** 1.0.0 使用的名称 */
const RETIRED_NAME = '函达';
const UNINSTALL_TIMEOUT_MS = 30_000;
const LOGIN_ITEM_TIMEOUT_MS = 5_000;
/** 没有登记时什么也不输出，同样算正常结束 */
const READ_REGISTRY_SCRIPT = `
Get-ItemProperty -LiteralPath $env:REGISTRY_KEY -ErrorAction SilentlyContinue | ConvertTo-Json
exit 0`;
/** 连同自检专用的上级分支一起清掉，除非另一次自检正在使用 */
const REMOVE_REGISTRY_SCRIPT = `
Remove-Item -LiteralPath $env:REGISTRY_KEY -Recurse -ErrorAction SilentlyContinue
$parent = Split-Path -Parent $env:REGISTRY_KEY
if ((Test-Path -LiteralPath $parent) -and -not (Get-ChildItem -LiteralPath $parent)) { Remove-Item -LiteralPath $parent }`;

export interface SetupReport {
  installMs: number;
  launchMs: number;
  installedBytes: number;
}

/** 登记在系统“已安装的应用”里的内容 */
interface Registration {
  DisplayName: string;
  DisplayVersion: string;
  DisplayIcon: string;
  InstallLocation: string;
  UninstallString: string;
  QuietUninstallString: string;
}

/** 登录 Windows 时自动启动的程序 */
interface LoginItems {
  VolantMail?: string;
}

interface SetupResult {
  exitCode: number;
  errorOutput: string;
}

/** 安装、使用、覆盖更新、从旧名称更新、卸载、重新安装、清空数据，以及几种装不上、卸不掉的情况，全程不打扰用户 */
class SetupVerification {
  readonly #setupPath: string;
  readonly #workspace: IsolatedWorkspace;
  readonly #program: ProgramUnderCheck;
  readonly #launcherPath: string;
  readonly #uninstallerPath: string;
  readonly #desktopShortcut: string;
  readonly #startMenuShortcut: string;

  constructor(setupPath: string, workspace: IsolatedWorkspace) {
    const programDir = path.join(workspace.programsDir, PRODUCT_NAME);
    this.#setupPath = setupPath;
    this.#workspace = workspace;
    this.#launcherPath = path.join(programDir, `${PRODUCT_NAME}.exe`);
    this.#uninstallerPath = path.join(programDir, `Uninstall ${PRODUCT_NAME}.exe`);
    this.#desktopShortcut = path.join(workspace.desktopDir, `${PRODUCT_NAME}.lnk`);
    this.#startMenuShortcut = path.join(workspace.startMenuDir, `${PRODUCT_NAME}.lnk`);
    this.#program = new ProgramUnderCheck({ launcherPath: this.#launcherPath, doubleClickPath: this.#desktopShortcut, programDir }, workspace);
  }

  async run(): Promise<SetupReport> {
    await check('没有权限时说明原因，不留下任何东西', () => this.#checkUnwritableLocation());
    const installMs = await check('安装到带中文与空格的位置', () => measureMs(() => this.#install(`--directory=${this.#workspace.programsDir}`)));
    await check('快捷方式与系统登记', () => this.#checkRegistration());
    const installedBytes = await measureDirectoryBytes(this.#program.programDir);
    const { laterLaunchMs } = await checkUsage(this.#program);
    await check('运行时覆盖更新，补齐缺失的文件，数据仍在并清理旧版本', () => this.#checkUpdate());
    await check('从 1.0.0 更新后，旧名称的程序与图标都换成新的', () => this.#checkRenaming());
    await check('运行时卸载，保留数据与用户自己的文件，不再开机启动', () => this.#checkUninstall());
    await check('重新安装后接着使用，再卸载并清空数据', () => this.#checkDataRemoval());
    await check('桌面快捷方式被拦下时照常装好', () => this.#checkBlockedDesktop());
    await check('程序文件被占用时说明原因，之后可以再次卸载', () => this.#checkOccupiedFiles());
    return { installMs, launchMs: laterLaunchMs, installedBytes };
  }

  async cleanUp(): Promise<void> {
    await this.#program.terminate();
    await runPowerShell(REMOVE_REGISTRY_SCRIPT, { REGISTRY_KEY: this.#workspace.registryKey });
  }

  /** 返回安装包给出的提醒，没有时为空 */
  async #install(...setupArguments: string[]): Promise<string> {
    const { exitCode, errorOutput } = await this.#runSilently(this.#setupPath, ...setupArguments);
    assert.equal(exitCode, 0, errorOutput);
    return errorOutput;
  }

  #runSilently(programPath: string, ...programArguments: string[]): Promise<SetupResult> {
    return new Promise((resolve, reject) => {
      const options = { env: { ...process.env, ...this.#workspace.environment } };
      execFile(programPath, ['--silent', ...programArguments], options, (error, _output, errorOutput) => {
        if (error && typeof error.code !== 'number') {
          reject(error);
          return;
        }
        resolve({ exitCode: Number(error?.code ?? 0), errorOutput });
      });
    });
  }

  get #shortcutPresence(): { desktop: boolean; startMenu: boolean } {
    return { desktop: existsSync(this.#desktopShortcut), startMenu: existsSync(this.#startMenuShortcut) };
  }

  #readRegistration(): Promise<Registration | null> {
    return this.#readRegistry<Registration>('Uninstall');
  }

  async #readLoginCommand(): Promise<string | undefined> {
    return (await this.#readRegistry<LoginItems>('Run'))?.VolantMail;
  }

  async #readRegistry<TContent>(subkey: string): Promise<TContent | null> {
    const content = await runPowerShell(READ_REGISTRY_SCRIPT, { REGISTRY_KEY: `${this.#workspace.registryKey}\\${subkey}` });
    return content === '' ? null : (JSON.parse(content) as TContent);
  }

  async #checkUnwritableLocation(): Promise<void> {
    const { exitCode, errorOutput } = await this.#runSilently(this.#setupPath, `--directory=${await this.#workspace.createUnwritableDir()}`);
    assert.equal(exitCode, 1);
    assert.match(errorOutput, /没有写入这个文件夹的权限/);
    assert.deepEqual(this.#shortcutPresence, { desktop: false, startMenu: false });
    assert.equal(await this.#readRegistration(), null);
  }

  async #checkRegistration(): Promise<void> {
    const registration = await this.#readRegistration();
    assert.ok(registration, '系统里没有登记');
    const uninstallCommand = `"${this.#uninstallerPath}"`;
    const { DisplayName, DisplayVersion, DisplayIcon, InstallLocation, UninstallString, QuietUninstallString } = registration;
    assert.deepEqual(
      { DisplayName, DisplayVersion, DisplayIcon, InstallLocation, UninstallString, QuietUninstallString },
      {
        DisplayName: PRODUCT_NAME,
        DisplayVersion: APP_VERSION,
        DisplayIcon: this.#launcherPath,
        InstallLocation: this.#program.programDir,
        UninstallString: uninstallCommand,
        QuietUninstallString: `${uninstallCommand} --silent`,
      },
    );
    // 桌面快捷方式在使用检查里会真的双击一次
    assert.deepEqual(this.#shortcutPresence, { desktop: true, startMenu: true });
  }

  /** 沿用上一项留下的状态：程序正在运行，窗口也开着 */
  async #checkUpdate(): Promise<void> {
    await mkdir(path.join(this.#program.programDir, OUTDATED_PACKAGE));
    // 模拟被安全软件误删。不指定位置，应当找到上次安装的地方并补齐
    await rm(this.#uninstallerPath);
    await this.#install();
    assert.ok(existsSync(this.#uninstallerPath), '缺失的文件没有补齐');
    await this.#program.waitForExit();
    assert.ok(!(await readdir(this.#program.programDir)).includes(OUTDATED_PACKAGE), '旧版本没有被清理');
    assert.equal((await listAccounts(this.#program)).length, 1);
    await this.#program.quit();
  }

  /** 把现有的程序与快捷方式改成 1.0.0 的样子，再加上两个固定在任务栏上的图标：一个指向旧程序，另一个与本程序无关 */
  async #checkRenaming(): Promise<void> {
    const { programDir } = this.#program;
    const { desktopDir, startMenuDir, taskbarDir } = this.#workspace;
    const retiredLauncher = path.join(programDir, `${RETIRED_NAME}.exe`);
    const pinnedShortcut = path.join(taskbarDir, `${RETIRED_NAME}.lnk`);
    const unrelatedShortcut = path.join(taskbarDir, '别的程序.lnk');
    const unrelatedTarget = path.join(await this.#program.findPackageDir('runtime'), 'node.exe');
    await mkdir(taskbarDir);
    await copyFile(this.#desktopShortcut, pinnedShortcut);
    await copyFile(this.#desktopShortcut, unrelatedShortcut);
    await rename(this.#launcherPath, retiredLauncher);
    await rename(this.#uninstallerPath, path.join(programDir, `卸载${RETIRED_NAME}.exe`));
    await rename(this.#desktopShortcut, path.join(desktopDir, `${RETIRED_NAME}.lnk`));
    await rename(this.#startMenuShortcut, path.join(startMenuDir, `${RETIRED_NAME}.lnk`));
    await retargetShortcut(unrelatedShortcut, unrelatedTarget);
    for (const shortcutPath of [pinnedShortcut, path.join(desktopDir, `${RETIRED_NAME}.lnk`), path.join(startMenuDir, `${RETIRED_NAME}.lnk`)]) {
      await retargetShortcut(shortcutPath, retiredLauncher);
    }

    await this.#install();
    const programNames = (await readdir(programDir)).filter((name) => name.endsWith('.exe')).sort();
    assert.deepEqual(programNames, [path.basename(this.#uninstallerPath), path.basename(this.#launcherPath)].sort());
    assert.deepEqual(await readdir(desktopDir), [path.basename(this.#desktopShortcut)]);
    assert.deepEqual(await readdir(startMenuDir), [path.basename(this.#startMenuShortcut)]);
    assert.equal(await readShortcutTarget(pinnedShortcut), this.#launcherPath);
    assert.equal(await readShortcutTarget(unrelatedShortcut), unrelatedTarget);
  }

  async #checkUninstall(): Promise<void> {
    await writeFile(path.join(this.#program.programDir, PERSONAL_FILE), '卸载不应删除这个文件');
    const client = new ApiClient();
    await client.signIn(await this.#program.launch());
    await client.request('/api/preferences', { method: 'PATCH', body: { launchesAtLogin: true } });
    await waitUntil(async () => (await this.#readLoginCommand()) === `"${this.#launcherPath}" --no-window`, '登记开机启动', LOGIN_ITEM_TIMEOUT_MS);

    await this.#uninstall();
    await this.#program.waitForExit();
    assert.equal(await this.#readLoginCommand(), undefined, '卸载后仍会开机启动');
    assert.deepEqual(await readdir(this.#program.programDir), [PERSONAL_FILE]);
    assert.deepEqual(this.#shortcutPresence, { desktop: false, startMenu: false });
    assert.ok(existsSync(path.join(this.#workspace.dataDir, 'mail.db')), '账户与邮件不应被删除');
  }

  async #checkDataRemoval(): Promise<void> {
    await this.#install(`--directory=${this.#workspace.programsDir}`, '--no-desktop-shortcut');
    assert.deepEqual(this.#shortcutPresence, { desktop: false, startMenu: true });
    assert.equal((await listAccounts(this.#program)).length, 1);
    await this.#uninstall('--remove-data');
    await this.#program.waitForExit();
    assert.equal(existsSync(this.#workspace.dataDir), false, '数据没有清空');
  }

  /** 用同名的目录占住位置，快捷方式便无法写入，与被安全软件拦下的结果相同 */
  async #checkBlockedDesktop(): Promise<void> {
    await mkdir(this.#desktopShortcut, { recursive: true });
    const notice = await this.#install(`--directory=${this.#workspace.programsDir}`);
    assert.match(notice, /没能在桌面放快捷方式/);
    assert.equal(this.#shortcutPresence.startMenu, true);
    assert.ok(await this.#readRegistration(), '系统里没有登记');
  }

  /** 沿用上一项装好的程序。平时由临时副本在后台卸载，看不到结果；这里自己准备副本并直接运行，等它给出说明 */
  async #checkOccupiedFiles(): Promise<void> {
    const uninstallerCopy = path.join(this.#workspace.temporaryDir, path.basename(this.#uninstallerPath));
    await copyFile(this.#uninstallerPath, uninstallerCopy);
    const occupiedFile = await open(path.join(await this.#program.findPackageDir('runtime'), 'node.exe'));
    try {
      const { exitCode, errorOutput } = await this.#runSilently(uninstallerCopy, `--installed-at=${this.#program.programDir}`);
      assert.equal(exitCode, 1);
      assert.match(errorOutput, /有文件正被占用/);
    } finally {
      await occupiedFile.close();
    }
    await this.#uninstall();
    assert.deepEqual(await readdir(this.#program.programDir), [PERSONAL_FILE]);
  }

  /** 使用登记在系统里的命令。卸载由临时副本完成，以登记消失作为结束的标志 */
  async #uninstall(...uninstallArguments: string[]): Promise<void> {
    const registration = await this.#readRegistration();
    assert.ok(registration, '系统里没有登记');
    const command = [registration.QuietUninstallString, ...uninstallArguments].join(' ');
    await promisify(execFile)(command, { shell: true, env: { ...process.env, ...this.#workspace.environment } });
    await waitUntil(async () => (await this.#readRegistration()) === null, '卸载完成', UNINSTALL_TIMEOUT_MS);
  }
}

export async function verifySetup(setupPath: string): Promise<SetupReport> {
  const workspace = await IsolatedWorkspace.create();
  const verification = new SetupVerification(setupPath, workspace);
  try {
    return await verification.run();
  } finally {
    await verification.cleanUp();
    await workspace.remove();
  }
}

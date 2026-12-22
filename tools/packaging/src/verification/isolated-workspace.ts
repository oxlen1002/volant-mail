import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { locateBrowser } from '../../../../apps/server/src/desktop/browser-locator.ts';
import { HiddenDesktop } from './hidden-desktop.ts';

/** 对“所有人”禁止新建文件与子目录。用系统内置的编号而不是名称，不受系统语言影响 */
const DENY_WRITING_RULE = '*S-1-1-0:(WD,AD)';

/**
 * 一次性的目录、不显示的桌面与对应的环境变量。成品在里面运行时，不读写正式的程序文件、账户数据与系统凭据，
 * 也不改动这台电脑的桌面、开始菜单、任务栏与各项系统登记。
 * 目录名特意带中文与空格，与中文用户名的电脑一致。
 */
export class IsolatedWorkspace {
  readonly programsDir: string;
  readonly dataDir: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly hiddenDesktop: HiddenDesktop;
  readonly #directory: string;

  private constructor(directory: string, hiddenDesktop: HiddenDesktop) {
    this.#directory = directory;
    this.hiddenDesktop = hiddenDesktop;
    this.programsDir = path.join(directory, '程序 文件');
    this.dataDir = path.join(directory, '用户 数据');
    this.environment = {
      VOLANT_DATA_DIR: this.dataDir,
      VOLANT_KEY_STORAGE: 'local-file',
      VOLANT_PORT: '0',
      VOLANT_INSTALL_DIR: this.programsDir,
      VOLANT_SETUP_SANDBOX: directory,
      TEMP: this.temporaryDir,
      TMP: this.temporaryDir,
    };
  }

  static async create(): Promise<IsolatedWorkspace> {
    // 找不到时成品会改用默认浏览器，那会出现在用户自己的桌面上
    if (!locateBrowser()) {
      throw new Error('自检需要系统里有 Edge 或 Chrome');
    }
    // 取完整路径：系统返回的临时目录可能是 8.3 短名，与进程列表里的路径对不上
    const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'volant-verify-')));
    const workspace = new IsolatedWorkspace(directory, await HiddenDesktop.create(path.basename(directory), directory));
    await mkdir(workspace.temporaryDir);
    return workspace;
  }

  /** 成品在隔离环境里使用的桌面、开始菜单、任务栏与注册表位置，约定见 native/shared/SystemLocations.cs */
  get desktopDir(): string {
    return path.join(this.#directory, 'Desktop');
  }

  get startMenuDir(): string {
    return path.join(this.#directory, 'Start Menu');
  }

  get taskbarDir(): string {
    return path.join(this.#directory, 'Taskbar');
  }

  get registryKey(): string {
    return `HKCU:\\Software\\Volant Mail Setup Check\\${path.basename(this.#directory)}`;
  }

  get temporaryDir(): string {
    return path.join(this.#directory, '临时 文件');
  }

  /** 建一个谁都不能写入的目录，模拟选了没有权限的位置 */
  async createUnwritableDir(): Promise<string> {
    const directory = path.join(this.#directory, '没有权限');
    await mkdir(directory);
    await promisify(execFile)('icacls.exe', [directory, '/deny', DENY_WRITING_RULE]);
    return directory;
  }

  async remove(): Promise<void> {
    await rm(this.#directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

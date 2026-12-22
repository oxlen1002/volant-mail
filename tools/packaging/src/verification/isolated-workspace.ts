import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { compileCSharp } from '../csharp-compiler.ts';
import { NATIVE_SOURCE_DIR } from '../packaging-paths.ts';

/** 对“所有人”禁止新建文件与子目录。用系统内置的编号而不是名称，不受系统语言影响 */
const DENY_WRITING_RULE = '*S-1-1-0:(WD,AD)';

/**
 * 一次性的目录与对应的环境变量。成品在里面运行时，不读写正式的程序文件、账户数据与系统凭据，
 * 也不改动这台电脑的桌面、开始菜单与已安装程序的登记。
 * 目录名特意带中文与空格，与中文用户名的电脑一致。
 */
export class IsolatedWorkspace {
  readonly programsDir: string;
  readonly dataDir: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly #directory: string;
  readonly #windowLogPath: string;

  private constructor(directory: string) {
    this.#directory = directory;
    this.#windowLogPath = path.join(directory, 'windows.log');
    this.programsDir = path.join(directory, '程序 文件');
    this.dataDir = path.join(directory, '用户 数据');
    this.environment = {
      VOLANT_DATA_DIR: this.dataDir,
      VOLANT_KEY_STORAGE: 'local-file',
      VOLANT_PORT: '0',
      VOLANT_INSTALL_DIR: this.programsDir,
      VOLANT_SETUP_SANDBOX: directory,
      VOLANT_WINDOW_LOG: this.#windowLogPath,
      // 函达从这里寻找 Edge，换成不显示画面的替身
      'ProgramFiles(x86)': this.#browserDir,
      TEMP: this.temporaryDir,
      TMP: this.temporaryDir,
    };
  }

  static async create(): Promise<IsolatedWorkspace> {
    // 取完整路径：系统返回的临时目录可能是 8.3 短名，与进程列表里的路径对不上
    const workspace = new IsolatedWorkspace(await realpath(await mkdtemp(path.join(tmpdir(), 'volant-verify-'))));
    await mkdir(workspace.temporaryDir);
    await workspace.#installBrowserStandIn();
    return workspace;
  }

  /** 安装包在隔离环境里使用的桌面与开始菜单，约定见 native/setup/SystemLocations.cs */
  get desktopDir(): string {
    return path.join(this.#directory, 'Desktop');
  }

  get startMenuDir(): string {
    return path.join(this.#directory, 'Start Menu');
  }

  get registryKey(): string {
    return `HKCU:\\Software\\Volant Mail Setup Check\\${path.basename(this.#directory)}`;
  }

  get temporaryDir(): string {
    return path.join(this.#directory, '临时 文件');
  }

  get #browserDir(): string {
    return path.join(this.#directory, '浏览器');
  }

  /** 至今打开过的窗口各自的地址，按先后排列 */
  async listOpenedWindows(): Promise<string[]> {
    const log = await readFile(this.#windowLogPath, 'utf8').catch(() => '');
    return [...log.matchAll(/--app=(\S+)/g)].map(([, address]) => address!);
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

  async #installBrowserStandIn(): Promise<void> {
    const applicationDir = path.join(this.#browserDir, 'Microsoft', 'Edge', 'Application');
    await mkdir(applicationDir, { recursive: true });
    await compileCSharp({
      sources: [path.join(NATIVE_SOURCE_DIR, 'verification', 'BrowserStandIn.cs')],
      outputPath: path.join(applicationDir, 'msedge.exe'),
      kind: 'window',
    });
  }
}

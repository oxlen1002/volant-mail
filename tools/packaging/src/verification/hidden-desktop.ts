import { type ChildProcessByStdio, execFile, spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { compileCSharp } from '../csharp-compiler.ts';
import { NATIVE_SOURCE_DIR } from '../packaging-paths.ts';

export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ApplicationWindow extends WindowBounds {
  title: string;
}

/** 一个不显示的桌面。成品在上面运行，窗口、托盘图标与通知都不会打扰正在使用电脑的人 */
export class HiddenDesktop {
  readonly #name: string;
  readonly #helperPath: string;

  private constructor(name: string, helperPath: string) {
    this.#name = name;
    this.#helperPath = helperPath;
  }

  static async create(name: string, helperDir: string): Promise<HiddenDesktop> {
    const sourceDir = path.join(NATIVE_SOURCE_DIR, 'verification');
    const helperPath = path.join(helperDir, 'HiddenDesktop.exe');
    await compileCSharp({
      sources: (await readdir(sourceDir)).map((fileName) => path.join(sourceDir, fileName)),
      outputPath: helperPath,
      kind: 'console',
      // 按实际像素读写窗口的位置，不经过系统缩放
      compilerOptions: [`/win32manifest:${path.join(NATIVE_SOURCE_DIR, 'shared', 'app.manifest')}`],
    });
    return new HiddenDesktop(name, helperPath);
  }

  /** 启动程序并立即返回。得到的进程会转交它的输出与退出码 */
  start(programPath: string, programArguments: string[], environment: NodeJS.ProcessEnv): ChildProcessByStdio<null, Readable, Readable> {
    return spawn(this.#helperPath, [this.#name, 'run', programPath, ...programArguments], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, ...environment },
    });
  }

  async listWindows(): Promise<ApplicationWindow[]> {
    const output = await this.#execute('list');
    return output
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [left, top, width, height, title = ''] = line.split('\t');
        return { left: Number(left), top: Number(top), width: Number(width), height: Number(height), title };
      });
  }

  async moveWindows({ left, top, width, height }: WindowBounds): Promise<void> {
    await this.#execute('move', left, top, width, height);
  }

  async closeWindows(): Promise<void> {
    await this.#execute('close');
  }

  async #execute(action: string, ...parameters: number[]): Promise<string> {
    const { stdout } = await promisify(execFile)(this.#helperPath, [this.#name, action, ...parameters.map(String)], { windowsHide: true });
    return stdout;
  }
}

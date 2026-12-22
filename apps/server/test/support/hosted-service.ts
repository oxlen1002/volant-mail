import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { HostStandIn } from './host-stand-in.ts';

/** 以独立进程运行服务时交给 Node.js 的参数 */
export const SERVICE_ARGUMENTS = ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../../src/main.ts', import.meta.url))];
const COMMAND_TIMEOUT_MS = 20_000;

/** 由替身桌面程序启动的真实服务进程 */
export interface HostedService {
  process: ChildProcess;
  standIn: HostStandIn;
  exited: Promise<unknown[]>;
}

/** 一套互不干扰的运行环境：独立的数据目录、端口与假的浏览器，不会打开真正的窗口 */
export async function prepareHostedEnvironment(homeDir: string): Promise<{ environment: NodeJS.ProcessEnv; browserPath: string }> {
  const programDir = path.join(homeDir, 'programs');
  const browserPath = path.join(programDir, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  await mkdir(path.dirname(browserPath), { recursive: true });
  await writeFile(browserPath, '');
  return {
    browserPath,
    environment: {
      ...process.env,
      'ProgramFiles(x86)': programDir,
      VOLANT_DATA_DIR: path.join(homeDir, 'mail-data'),
      VOLANT_KEY_STORAGE: 'local-file',
      VOLANT_PORT: '0',
    },
  };
}

export function startHostedService(environment: NodeJS.ProcessEnv, commandArguments: string[] = []): HostedService {
  const service = spawn(process.execPath, [...SERVICE_ARGUMENTS, ...commandArguments], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...environment, VOLANT_DESKTOP_HOST: '1' },
  });
  return { process: service, standIn: new HostStandIn(service.stdin as Writable, service.stdout as Readable), exited: once(service, 'exit') };
}

/** 运行安装包使用的维护命令，做完才返回 */
export async function runMaintenanceCommand(environment: NodeJS.ProcessEnv, command: string): Promise<void> {
  await promisify(execFile)(process.execPath, [...SERVICE_ARGUMENTS, command], { env: environment, timeout: COMMAND_TIMEOUT_MS });
}

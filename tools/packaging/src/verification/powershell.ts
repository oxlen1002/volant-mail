import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** 执行一段系统脚本。路径等内容经环境变量传入，不拼进脚本，含有引号或中文时也不会出错 */
export async function runPowerShell(script: string, environment: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await promisify(execFile)(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n${script}`],
    { windowsHide: true, env: { ...process.env, ...environment } },
  );
  return stdout.trim();
}

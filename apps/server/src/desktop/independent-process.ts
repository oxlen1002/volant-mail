import { spawn } from 'node:child_process';

interface IndependentProcessOptions {
  /** 不显示程序自己的窗口。用来打开界面的程序不能设置，否则界面也会被隐藏 */
  isHidden?: boolean;
}

/**
 * 启动一个不随本进程结束的程序，成功启动后返回。
 * 必须与本进程分离：在 Windows 上，Node.js 退出时会一并结束由它直接启动的程序。
 */
export function startIndependentProcess(
  command: string,
  commandArguments: string[],
  { isHidden = false }: IndependentProcessOptions = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArguments, { detached: true, stdio: 'ignore', windowsHide: isHidden });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

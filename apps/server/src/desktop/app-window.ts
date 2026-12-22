import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { DATA_LAYOUT } from '../storage/data-layout.ts';
import { locateBrowser } from './browser-locator.ts';
import { startIndependentProcess } from './independent-process.ts';

/** 浏览器运行期间会占住资料目录里的这个文件，最后一个窗口关闭后自动消失 */
const PROFILE_LOCK_FILE = 'lockfile';
const CLOSE_TIMEOUT_MS = 3_000;
const CLOSE_CHECK_INTERVAL_MS = 100;

const WINDOW_ARGUMENTS = [
  '--window-size=1360,880',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-mode',
  '--disable-extensions',
  '--disable-sync',
  // 邮件内容常为多语言，翻译提示条会反复打断阅读
  '--disable-features=Translate,TranslateUI,msImplicitSignin,msEdgeSidebarV2',
];

interface WindowCommand {
  browserPath: string;
  windowArguments: string[];
}

/**
 * 应用窗口没有地址栏与标签页，由系统里的浏览器显示；找不到可用的浏览器时返回 null。
 * 使用独立的资料目录，与用户日常浏览互不影响，浏览器插件也读不到邮件内容。
 */
function resolveWindowCommand(launchUrl: string, dataDir: string): WindowCommand | null {
  const browserPath = locateBrowser();
  if (!browserPath) {
    return null;
  }
  const profileDir = path.join(dataDir, DATA_LAYOUT.windowProfileDirectory);
  return { browserPath, windowArguments: [`--app=${launchUrl}`, `--user-data-dir=${profileDir}`, ...WINDOW_ARGUMENTS] };
}

/** 打开本实例自己的窗口。返回的进程会在所有窗口关闭后退出，本进程结束时窗口也随之关闭 */
export function openAppWindow(launchUrl: string, dataDir: string): ChildProcess | null {
  const command = resolveWindowCommand(launchUrl, dataDir);
  return command && spawn(command.browserPath, command.windowArguments, { stdio: 'ignore' });
}

/** 为另一个正在运行的实例打开窗口。本进程随后就会退出，窗口不能跟着关闭。返回 false 表示没有可用的浏览器 */
export async function openIndependentAppWindow(launchUrl: string, dataDir: string): Promise<boolean> {
  const command = resolveWindowCommand(launchUrl, dataDir);
  if (!command) {
    return false;
  }
  await startIndependentProcess(command.browserPath, command.windowArguments);
  return true;
}

/** 等所有窗口关闭、不再占用资料目录。服务退出后浏览器还需要片刻收尾，一直等不到说明窗口仍然开着 */
export async function waitForAppWindowsToClose(dataDir: string): Promise<void> {
  const lockFilePath = path.join(dataDir, DATA_LAYOUT.windowProfileDirectory, PROFILE_LOCK_FILE);
  const deadline = Date.now() + CLOSE_TIMEOUT_MS;
  while (existsSync(lockFilePath)) {
    if (Date.now() > deadline) {
      throw new Error(`还有${PRODUCT_NAME}的窗口没有关闭，请关闭后再试`);
    }
    await delay(CLOSE_CHECK_INTERVAL_MS);
  }
}

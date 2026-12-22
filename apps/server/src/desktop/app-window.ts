import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { DATA_LAYOUT } from '../storage/data-layout.ts';
import { locateBrowser } from './browser-locator.ts';

/** 浏览器运行期间会占住资料目录里的这个文件，最后一个窗口关闭后自动消失 */
const PROFILE_LOCK_FILE = 'lockfile';
const CLOSE_TIMEOUT_MS = 3_000;
const CLOSE_CHECK_INTERVAL_MS = 100;

const DEFAULT_WINDOW_SIZE = '--window-size=1360,880';
const WINDOW_ARGUMENTS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-mode',
  '--disable-extensions',
  '--disable-sync',
  // 邮件内容常为多语言，翻译提示条会反复打断阅读
  '--disable-features=Translate,TranslateUI,msImplicitSignin,msEdgeSidebarV2',
];

/** 浏览器自己的设置文件里与窗口有关的部分 */
interface BrowserPreferences {
  browser?: { app_window_placement?: Record<string, unknown> };
}

export interface WindowCommand {
  browserPath: string;
  windowArguments: string[];
}

/** 应用窗口独立的资料目录，与用户日常浏览互不影响，浏览器插件也读不到邮件内容 */
export function getWindowProfileDir(dataDir: string): string {
  return path.join(dataDir, DATA_LAYOUT.windowProfileDirectory);
}

/** 浏览器会按地址记住窗口上次的位置、大小与是否最大化。读不到时视为还没有打开过 */
function hasSavedPlacement(profileDir: string, launchUrl: string): boolean {
  const { hostname, pathname } = new URL(launchUrl);
  try {
    const preferences = JSON.parse(readFileSync(path.join(profileDir, 'Default', 'Preferences'), 'utf8')) as BrowserPreferences;
    return `${hostname}_${pathname}` in (preferences.browser?.app_window_placement ?? {});
  } catch {
    return false;
  }
}

/** 应用窗口没有地址栏与标签页，由系统里的浏览器显示；找不到可用的浏览器时返回 null */
export function resolveWindowCommand(launchUrl: string, dataDir: string, browserPath = locateBrowser()): WindowCommand | null {
  if (!browserPath) {
    return null;
  }
  const profileDir = getWindowProfileDir(dataDir);
  return {
    browserPath,
    windowArguments: [
      `--app=${launchUrl}`,
      `--user-data-dir=${profileDir}`,
      // 每次都给出尺寸会盖掉用户调整过的窗口
      ...(hasSavedPlacement(profileDir, launchUrl) ? [] : [DEFAULT_WINDOW_SIZE]),
      ...WINDOW_ARGUMENTS,
    ],
  };
}

/** 打开窗口。返回的进程会在所有窗口关闭后退出，本进程结束时窗口也随之关闭 */
export async function openAttachedWindow({ browserPath, windowArguments }: WindowCommand): Promise<ChildProcess> {
  const browser = spawn(browserPath, windowArguments, { stdio: 'ignore' });
  await once(browser, 'spawn');
  return browser;
}

/** 等所有窗口关闭、不再占用资料目录。服务退出后浏览器还需要片刻收尾，一直等不到说明窗口仍然开着 */
export async function waitForAppWindowsToClose(dataDir: string): Promise<void> {
  const lockFilePath = path.join(getWindowProfileDir(dataDir), PROFILE_LOCK_FILE);
  const deadline = Date.now() + CLOSE_TIMEOUT_MS;
  while (existsSync(lockFilePath)) {
    if (Date.now() > deadline) {
      throw new Error(`还有 ${PRODUCT_NAME} 的窗口没有关闭，请关闭后再试`);
    }
    await delay(CLOSE_CHECK_INTERVAL_MS);
  }
}

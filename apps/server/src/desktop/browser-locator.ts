import { existsSync } from 'node:fs';
import path from 'node:path';

const WINDOWS_CANDIDATES = [
  ['Microsoft', 'Edge', 'Application', 'msedge.exe'],
  ['Google', 'Chrome', 'Application', 'chrome.exe'],
];

const MAC_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

const LINUX_COMMANDS = ['microsoft-edge', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];

function listCandidates(environment: NodeJS.ProcessEnv): string[] {
  switch (process.platform) {
    case 'win32': {
      const installRoots = [environment['ProgramFiles(x86)'], environment.ProgramFiles, environment.LOCALAPPDATA];
      return WINDOWS_CANDIDATES.flatMap((segments) =>
        installRoots.filter((root) => root !== undefined).map((root) => path.join(root, ...segments)),
      );
    }
    case 'darwin':
      return MAC_CANDIDATES;
    default: {
      const searchPaths = (environment.PATH ?? '').split(path.delimiter).filter(Boolean);
      return LINUX_COMMANDS.flatMap((command) => searchPaths.map((searchPath) => path.join(searchPath, command)));
    }
  }
}

/** 复用系统自带的 Chromium 内核浏览器作为窗口，不必随应用再打包一份几百 MB 的运行时 */
export function locateBrowser(environment: NodeJS.ProcessEnv = process.env): string | null {
  return listCandidates(environment).find((candidate) => existsSync(candidate)) ?? null;
}

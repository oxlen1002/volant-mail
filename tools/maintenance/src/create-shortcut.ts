import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from '@volant/shared/brand';

/**
 * 在桌面创建快捷方式，双击即可打开 Volant Mail，不会出现命令行窗口。
 * 用法：npm run shortcut [-- --output=<其他目录>]
 */
const PROJECT_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const MAIN_SCRIPT = path.join(PROJECT_DIR, 'apps', 'server', 'src', 'main.ts');
const WEB_ENTRY = path.join(PROJECT_DIR, 'apps', 'web', 'dist', 'index.html');
const ICON_FILE = fileURLToPath(new URL('../assets/volant-mail.ico', import.meta.url));

/**
 * 不使用更常见的 WScript.Shell：项目路径含有系统代码页以外的字符时，它会把这些字符静默写成问号。
 * 所有取值经环境变量传入，路径里的空格与引号无需转义。
 */
const CREATE_SHORTCUT_COMMAND = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$directory = if ($env:SHORTCUT_DIRECTORY) { $env:SHORTCUT_DIRECTORY } else { [Environment]::GetFolderPath('Desktop') }
$fileName = "$env:SHORTCUT_NAME.lnk"
$shortcutPath = Join-Path $directory $fileName
[IO.File]::WriteAllBytes($shortcutPath, [byte[]]@())
$link = (New-Object -ComObject Shell.Application).NameSpace($directory).ParseName($fileName).GetLink
$link.Path = $env:SHORTCUT_TARGET
$link.Arguments = $env:SHORTCUT_ARGUMENTS
$link.WorkingDirectory = $env:SHORTCUT_WORKING_DIRECTORY
$link.Description = $env:SHORTCUT_DESCRIPTION
$link.SetIconLocation($env:SHORTCUT_ICON, 0)
$link.Save($shortcutPath)
Write-Output $shortcutPath
`;

const runFile = promisify(execFile);

async function createWindowsShortcut(directory: string | null): Promise<string> {
  const systemDir = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const { stdout } = await runFile(
    path.join(systemDir, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', CREATE_SHORTCUT_COMMAND],
    {
      windowsHide: true,
      env: {
        ...process.env,
        SHORTCUT_NAME: PRODUCT_NAME,
        SHORTCUT_DESCRIPTION: PRODUCT_DESCRIPTION,
        SHORTCUT_DIRECTORY: directory ?? '',
        // Node 是命令行程序，直接启动会弹出控制台窗口；conhost 的无界面模式可以避免
        SHORTCUT_TARGET: path.join(systemDir, 'conhost.exe'),
        SHORTCUT_ARGUMENTS: `--headless "${process.execPath}" --disable-warning=ExperimentalWarning "${MAIN_SCRIPT}"`,
        SHORTCUT_WORKING_DIRECTORY: PROJECT_DIR,
        SHORTCUT_ICON: ICON_FILE,
      },
    },
  );
  return stdout.trim();
}

const { values } = parseArgs({ options: { output: { type: 'string' } } });
if (process.platform !== 'win32') {
  console.log(`当前系统请直接运行：\n  cd "${PROJECT_DIR}" && npm start`);
} else if (!existsSync(WEB_ENTRY)) {
  console.error('界面尚未构建，请先运行 npm run build，再创建快捷方式。');
  process.exitCode = 1;
} else {
  const shortcutPath = await createWindowsShortcut(values.output ? path.resolve(values.output) : null);
  console.log(`已创建：${shortcutPath}\n移动项目目录或更换 Node.js 安装位置后，请重新运行一次。`);
}

import { runPowerShell } from './powershell.ts';

/** 路径里有中文时，脚本里常用的 WScript.Shell 在非中文系统上会出错，因此使用资源管理器自己的接口 */
const SHORTCUT_SCRIPT = `
$folder = (New-Object -ComObject Shell.Application).NameSpace((Split-Path -Parent $env:SHORTCUT_PATH))
$link = $folder.ParseName((Split-Path -Leaf $env:SHORTCUT_PATH)).GetLink
if ($env:TARGET_PATH) {
  $link.Path = $env:TARGET_PATH
  $link.Save()
}
$link.Path`;

export function readShortcutTarget(shortcutPath: string): Promise<string> {
  return runPowerShell(SHORTCUT_SCRIPT, { SHORTCUT_PATH: shortcutPath, TARGET_PATH: '' });
}

export async function retargetShortcut(shortcutPath: string, targetPath: string): Promise<void> {
  await runPowerShell(SHORTCUT_SCRIPT, { SHORTCUT_PATH: shortcutPath, TARGET_PATH: targetPath });
}

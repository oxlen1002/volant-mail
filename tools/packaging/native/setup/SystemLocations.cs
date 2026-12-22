using System;
using System.IO;

namespace VolantMail.Setup
{
    /// <summary>
    /// 安装与卸载会改动的系统位置，全部属于当前用户，因此不需要管理员权限。
    /// 自检时整体换到一个隔离的目录与注册表分支，不影响这台电脑。
    /// </summary>
    internal sealed class SystemLocations
    {
        private const string SandboxVariable = "VOLANT_SETUP_SANDBOX";
        private const string UninstallRegistryKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VolantMail";
        private const string SandboxRegistryKey = @"Software\Volant Mail Setup Check\";
        private const string ShortcutExtension = ".lnk";

        public readonly string DefaultDirectory;
        public readonly string DesktopShortcut;
        public readonly string StartMenuShortcut;
        /// <summary>“设置 → 应用”从这里读取已安装的程序</summary>
        public readonly string RegistryKey;

        private SystemLocations(string programsDirectory, string desktopDirectory, string startMenuDirectory, string registryKey)
        {
            DefaultDirectory = Path.Combine(programsDirectory, BuildInfo.LatinName);
            DesktopShortcut = Path.Combine(desktopDirectory, BuildInfo.ProductName + ShortcutExtension);
            StartMenuShortcut = Path.Combine(startMenuDirectory, BuildInfo.ProductName + ShortcutExtension);
            RegistryKey = registryKey;
        }

        public static SystemLocations Resolve()
        {
            string sandbox = Environment.GetEnvironmentVariable(SandboxVariable);
            if (!string.IsNullOrEmpty(sandbox))
            {
                return new SystemLocations(
                    Path.Combine(sandbox, "Programs"),
                    Path.Combine(sandbox, "Desktop"),
                    Path.Combine(sandbox, "Start Menu"),
                    SandboxRegistryKey + Path.GetFileName(sandbox));
            }
            return new SystemLocations(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"),
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                UninstallRegistryKey);
        }
    }
}

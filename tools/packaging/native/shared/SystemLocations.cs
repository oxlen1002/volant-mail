using System;
using System.IO;

namespace VolantMail
{
    /// <summary>
    /// 本程序会改动的系统位置，全部属于当前用户，因此不需要管理员权限。
    /// 自检时整体换到一个隔离的目录与注册表分支，不影响这台电脑。
    /// </summary>
    internal sealed class SystemLocations
    {
        private const string SandboxVariable = "VOLANT_SETUP_SANDBOX";
        private const string SandboxRegistryKey = @"Software\Volant Mail Setup Check\";
        private const string UninstallRegistryKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VolantMail";
        private const string LoginItemsRegistryKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        /// <summary>用户固定在任务栏上的图标，系统以快捷方式的形式放在这里</summary>
        private const string PinnedDirectory = @"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar";

        /// <summary>安装包默认把程序放在它的下一级</summary>
        public readonly string Programs;
        public readonly string Desktop;
        public readonly string StartMenu;
        public readonly string TaskbarPins;
        /// <summary>“设置 → 应用”从这里读取已安装的程序</summary>
        public readonly string UninstallKey;
        /// <summary>登录时自动启动的程序</summary>
        public readonly string LoginItemsKey;

        private SystemLocations(string programs, string desktop, string startMenu, string taskbarPins, string uninstallKey, string loginItemsKey)
        {
            Programs = programs;
            Desktop = desktop;
            StartMenu = startMenu;
            TaskbarPins = taskbarPins;
            UninstallKey = uninstallKey;
            LoginItemsKey = loginItemsKey;
        }

        public static SystemLocations Resolve()
        {
            string sandbox = Environment.GetEnvironmentVariable(SandboxVariable);
            if (!string.IsNullOrEmpty(sandbox))
            {
                string sandboxKey = SandboxRegistryKey + Path.GetFileName(sandbox);
                return new SystemLocations(
                    Path.Combine(sandbox, "Programs"),
                    Path.Combine(sandbox, "Desktop"),
                    Path.Combine(sandbox, "Start Menu"),
                    Path.Combine(sandbox, "Taskbar"),
                    sandboxKey + @"\Uninstall",
                    sandboxKey + @"\Run");
            }
            return new SystemLocations(
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"),
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), PinnedDirectory),
                UninstallRegistryKey,
                LoginItemsRegistryKey);
        }
    }
}

using System;

namespace VolantMail.Launcher
{
    /// <summary>安装版：程序文件由安装包放在启动器旁边，直接启动即可</summary>
    internal static class InstalledEdition
    {
        public static LaunchPlan CreatePlan(bool isHeadless)
        {
            ServiceCommand command = new PackageStore(AppDomain.CurrentDomain.BaseDirectory).ServiceCommand;
            return new LaunchPlan(() => LocalService.Start(command, isHeadless), false);
        }
    }
}

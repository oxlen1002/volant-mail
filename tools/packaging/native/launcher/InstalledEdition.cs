using System;

namespace VolantMail.Launcher
{
    /// <summary>安装版：程序文件由安装包放在启动器旁边，直接启动即可</summary>
    internal static class InstalledEdition
    {
        public static void Launch(bool isHeadless)
        {
            // 后台服务会沿用当前目录并一直占用它，留在安装目录里会妨碍卸载
            Environment.CurrentDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            LocalService.Start(new PackageStore(AppDomain.CurrentDomain.BaseDirectory).ServiceCommand, isHeadless);
        }
    }
}

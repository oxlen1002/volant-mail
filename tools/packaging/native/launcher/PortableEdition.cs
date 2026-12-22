using System;
using System.IO;

namespace VolantMail.Launcher
{
    /// <summary>免安装版：程序文件内嵌在 exe 里，首次使用时解开到用户目录</summary>
    internal static class PortableEdition
    {
        /// <summary>改变程序文件的存放位置，例如 C 盘空间不足时</summary>
        private const string InstallDirectoryVariable = "VOLANT_INSTALL_DIR";

        public static void Launch(bool isHeadless)
        {
            using (EmbeddedPackages packages = EmbeddedPackages.Open())
            {
                PackageStore store = new PackageStore(ResolveDirectory());
                Action start = () =>
                {
                    store.Prepare(packages);
                    LocalService.Start(store.ServiceCommand, isHeadless);
                };
                if (isHeadless || store.Contains(packages))
                {
                    start();
                }
                else
                {
                    SplashWindow.ShowWhile(start);
                }
                store.RemoveOutdated();
            }
        }

        private static string ResolveDirectory()
        {
            string customLocation = Environment.GetEnvironmentVariable(InstallDirectoryVariable);
            return string.IsNullOrEmpty(customLocation) ? PackageStore.PortableDirectory : Path.Combine(Path.GetFullPath(customLocation), BuildInfo.LatinName);
        }
    }
}

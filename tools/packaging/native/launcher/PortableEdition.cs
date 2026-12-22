using System;
using System.IO;
using System.Threading.Tasks;

namespace VolantMail.Launcher
{
    /// <summary>免安装版：程序文件内嵌在 exe 里，首次使用时解开到用户目录</summary>
    internal static class PortableEdition
    {
        /// <summary>改变程序文件的存放位置，例如 C 盘空间不足时</summary>
        private const string InstallDirectoryVariable = "VOLANT_INSTALL_DIR";

        public static LaunchPlan CreatePlan(bool isHeadless)
        {
            PackageStore store = new PackageStore(ResolveDirectory());
            using (EmbeddedPackages packages = EmbeddedPackages.Open())
            {
                return new LaunchPlan(() => Start(store, isHeadless), !isHeadless && !store.Contains(packages));
            }
        }

        private static LocalService Start(PackageStore store, bool isHeadless)
        {
            using (EmbeddedPackages packages = EmbeddedPackages.Open())
            {
                store.Prepare(packages);
            }
            LocalService service = LocalService.Start(store.ServiceCommand, isHeadless);
            // 旧版本的文件可能还要片刻才会释放，放到后台去等，不耽误窗口打开
            Task.Run(() => store.RemoveOutdated());
            return service;
        }

        private static string ResolveDirectory()
        {
            string customLocation = Environment.GetEnvironmentVariable(InstallDirectoryVariable);
            return string.IsNullOrEmpty(customLocation) ? PackageStore.PortableDirectory : Path.Combine(Path.GetFullPath(customLocation), BuildInfo.ProductName);
        }
    }
}

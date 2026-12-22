using System;
using System.Windows;

namespace VolantMail.Setup
{
    /// <summary>
    /// 安装包与卸载程序是同一份代码：内嵌了程序文件的是安装包，没有内嵌的是放在安装目录里的卸载程序。
    /// 命令行用法见 SetupOptions。
    /// </summary>
    internal static class Program
    {
        private const string SetupWorkName = "VolantMail-Setup";
        /// <summary>批量部署时，前一次安装或卸载可能还在收尾</summary>
        private const int SilentTimeoutMs = 60000;

        [STAThread]
        private static int Main(string[] arguments)
        {
            SetupOptions options = new SetupOptions();
            try
            {
                options.Apply(arguments);
                Run(options, arguments);
                return 0;
            }
            catch (Exception exception)
            {
                if (options.IsSilent)
                {
                    StandardStreams.WriteError(exception.Message);
                }
                else
                {
                    MessageBox.Show(exception.Message, BuildInfo.ProductName, MessageBoxButton.OK, MessageBoxImage.Error);
                }
                return 1;
            }
        }

        private static void Run(SetupOptions options, string[] arguments)
        {
            SystemLocations locations = SystemLocations.Resolve();
            if (!EmbeddedPackages.Exist && options.InstalledAt == null)
            {
                Uninstaller.StartFromTemporaryCopy(arguments);
                return;
            }
            ExclusiveWork.Run(SetupWorkName, options.IsSilent ? SilentTimeoutMs : 0, "安装或卸载已经在进行，请先完成它。", () =>
            {
                if (EmbeddedPackages.Exist)
                {
                    RunInstaller(new Installer(locations), options);
                }
                else
                {
                    RunUninstaller(new Uninstaller(options.InstalledAt, locations), options);
                }
            });
        }

        private static void RunInstaller(Installer installer, SetupOptions options)
        {
            string directory = options.Directory == null ? installer.DefaultDirectory : Installer.ResolveDirectory(options.Directory);
            if (options.IsSilent)
            {
                installer.Install(directory, installer.IsDesktopShortcutWanted && !options.IsDesktopShortcutSkipped, new Progress<SetupProgress>());
                if (installer.IsDesktopShortcutBlocked)
                {
                    StandardStreams.WriteError(Installer.DesktopShortcutBlockedNotice);
                }
            }
            else
            {
                new InstallFlow(installer, directory).Run();
            }
        }

        private static void RunUninstaller(Uninstaller uninstaller, SetupOptions options)
        {
            if (options.IsSilent)
            {
                uninstaller.Uninstall(options.IsDataRemoved, new Progress<SetupProgress>());
            }
            else
            {
                new UninstallFlow(uninstaller).Run();
            }
        }
    }
}

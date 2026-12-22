using System;
using System.Diagnostics;
using System.IO;
using System.Linq;

namespace VolantMail.Setup
{
    /// <summary>安装目录里的内容：启动器、卸载程序，以及由 PackageStore 管理的程序文件</summary>
    internal sealed class InstallationFiles
    {
        /// <summary>开始更新或卸载之前，提醒用户窗口会被关闭</summary>
        public const string RunningNotice = BuildInfo.ProductName + " 正在运行，会先关闭它。没写完的邮件已保存。";
        /// <summary>1.0.0 使用的名称。更新时换成新的文件，旧的要清掉</summary>
        public const string RetiredProductName = "函达";

        private const string ServiceProcessName = "node";

        public readonly string Directory;
        public readonly string Launcher;
        public readonly string Uninstaller;
        public readonly string RetiredLauncher;
        public readonly PackageStore Packages;

        private readonly string retiredUninstaller;

        public InstallationFiles(string directory)
        {
            Directory = directory;
            Launcher = Path.Combine(directory, BuildInfo.ProductName + ".exe");
            Uninstaller = Path.Combine(directory, "Uninstall " + BuildInfo.ProductName + ".exe");
            RetiredLauncher = Path.Combine(directory, RetiredProductName + ".exe");
            retiredUninstaller = Path.Combine(directory, "卸载" + RetiredProductName + ".exe");
            Packages = new PackageStore(directory);
        }

        /// <summary>安装在这个位置的程序是否正在运行</summary>
        public bool IsRunning
        {
            get
            {
                return Process.GetProcessesByName(ServiceProcessName).Any(process =>
                {
                    using (process)
                    {
                        string executablePath = GetExecutablePath(process);
                        return executablePath != null && executablePath.StartsWith(Directory + "\\", StringComparison.OrdinalIgnoreCase);
                    }
                });
            }
        }

        /// <summary>逐个写好再替换，中途断电不会留下残缺的程序</summary>
        public void WritePrograms()
        {
            Write(BuildInfo.LauncherResource, Launcher);
            Write(BuildInfo.UninstallerResource, Uninstaller);
        }

        /// <summary>清理旧版本的程序文件与旧名称的启动器。被占用而清不掉的留到下一次，不影响新版本使用</summary>
        public void RemoveOutdated()
        {
            Packages.RemoveOutdated();
            try
            {
                RemoveRetiredPrograms();
            }
            catch (IOException)
            {
            }
        }

        public void RemoveAll()
        {
            // 磁盘不存在或没有权限时，安装目录根本没有建成
            if (!System.IO.Directory.Exists(Directory))
            {
                return;
            }
            Packages.RemoveAll();
            Retry.WhileOccupied(() => File.Delete(Launcher));
            Retry.WhileOccupied(() => File.Delete(Uninstaller));
            RemoveRetiredPrograms();
            RemoveDirectoryIfEmpty();
        }

        private void RemoveRetiredPrograms()
        {
            Retry.WhileOccupied(() => File.Delete(retiredUninstaller));
            Retry.WhileOccupied(() => File.Delete(RetiredLauncher));
        }

        /// <summary>目录里若有用户自己放的文件，会原样保留。空目录被别的窗口占用而删不掉也无妨，不算失败</summary>
        private void RemoveDirectoryIfEmpty()
        {
            if (System.IO.Directory.EnumerateFileSystemEntries(Directory).Any())
            {
                return;
            }
            try
            {
                Retry.WhileOccupied(() => System.IO.Directory.Delete(Directory));
            }
            catch (IOException)
            {
            }
        }

        private static void Write(string resourceName, string path)
        {
            string stagingPath = path + ".partial";
            using (Stream content = EmbeddedResource.Open(resourceName))
            using (FileStream target = File.Create(stagingPath))
            {
                content.CopyTo(target);
            }
            Retry.WhileOccupied(() =>
            {
                File.Delete(path);
                File.Move(stagingPath, path);
            });
        }

        private static string GetExecutablePath(Process process)
        {
            try
            {
                return process.MainModule.FileName;
            }
            catch (Exception exception)
            {
                // 其他用户的进程，或者刚好退出了
                if (exception is System.ComponentModel.Win32Exception || exception is InvalidOperationException)
                {
                    return null;
                }
                throw;
            }
        }
    }
}

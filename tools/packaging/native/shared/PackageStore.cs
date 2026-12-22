using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using VolantMail.Packaging;

namespace VolantMail
{
    /// <summary>
    /// 解开后的程序文件。每个版本各占一个目录，更新时新旧互不干扰。
    /// 存放位置可以由用户指定，因此只清理名称属于本程序的目录，不碰旁边的其他内容。
    /// </summary>
    internal sealed class PackageStore
    {
        private const string StagingSuffix = ".partial";
        private const string RemovalSuffix = ".removed";
        private const string PrepareWorkName = "VolantMail-Install";
        private const int PrepareTimeoutMs = 60000;

        /// <summary>免安装版默认使用的位置。安装包不能装到这里，否则两边会互相清理对方的文件</summary>
        public static readonly string PortableDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), BuildInfo.ProductName);

        private static readonly string[] CurrentDirectories = { BuildInfo.RuntimeDirectory, BuildInfo.ApplicationDirectory };

        private readonly string rootDirectory;

        public PackageStore(string rootDirectory)
        {
            this.rootDirectory = rootDirectory;
        }

        /// <summary>当前版本的后端程序</summary>
        public ServiceCommand ServiceCommand
        {
            get { return new ServiceCommand(Path.Combine(rootDirectory, BuildInfo.RuntimeDirectory), Path.Combine(rootDirectory, BuildInfo.ApplicationDirectory)); }
        }

        public bool Contains(EmbeddedPackages packages)
        {
            return packages.All.All(Contains);
        }

        /// <summary>还需要多少空间才能放下当前版本</summary>
        public long MeasureMissing(EmbeddedPackages packages)
        {
            return packages.All.Where(archive => !Contains(archive)).Sum(archive => archive.UnpackedBytes);
        }

        /// <summary>连续双击会同时启动两个进程，这里保证只解开一次。每放好一份就通知一次</summary>
        public void Prepare(EmbeddedPackages packages, Action<PackageArchive> onInstalled = null)
        {
            if (Contains(packages))
            {
                return;
            }
            ExclusiveWork.Run(PrepareWorkName, PrepareTimeoutMs, "另一个窗口正在准备程序文件，请稍后再试", () =>
            {
                foreach (PackageArchive archive in packages.All.Where(archive => !Contains(archive)))
                {
                    Install(archive);
                    if (onInstalled != null)
                    {
                        onInstalled(archive);
                    }
                }
            });
        }

        /// <summary>清理旧版本。仍在运行的旧版本清不掉，留到下一次</summary>
        public void RemoveOutdated()
        {
            foreach (string directory in FindPackageDirectories())
            {
                if (!CurrentDirectories.Contains(Path.GetFileName(directory), StringComparer.OrdinalIgnoreCase))
                {
                    TryRemove(directory);
                }
            }
        }

        /// <summary>卸载时删除全部版本</summary>
        public void RemoveAll()
        {
            foreach (string directory in FindPackageDirectories())
            {
                Remove(directory);
            }
        }

        /// <summary>目录名形如“runtime-版本-摘要”，同类的目录前缀相同</summary>
        private IEnumerable<string> FindPackageDirectories()
        {
            if (!Directory.Exists(rootDirectory))
            {
                return new string[0];
            }
            string[] prefixes = CurrentDirectories.Select(name => name.Substring(0, name.IndexOf('-') + 1)).ToArray();
            return Directory.GetDirectories(rootDirectory)
                .Where(directory => prefixes.Any(prefix => Path.GetFileName(directory).StartsWith(prefix, StringComparison.OrdinalIgnoreCase)));
        }

        private static void TryRemove(string directory)
        {
            try
            {
                Remove(directory);
            }
            catch (IOException)
            {
            }
        }

        /// <summary>
        /// 先改名再删除：目录里只要还有文件正被使用，改名就会整个失败，不会把仍在运行的版本删掉一半。
        /// 后台服务刚刚退出时，系统还要片刻才会释放文件，因此稍等再试。
        /// </summary>
        private static void Remove(string directory)
        {
            string retiredDirectory = directory.EndsWith(RemovalSuffix) ? directory : directory + RemovalSuffix;
            Retry.WhileOccupied(() =>
            {
                if (retiredDirectory != directory && Directory.Exists(directory))
                {
                    DeleteIfExists(retiredDirectory);
                    Directory.Move(directory, retiredDirectory);
                }
                DeleteIfExists(retiredDirectory);
            });
        }

        private bool Contains(PackageArchive archive)
        {
            return archive.MatchesFilesIn(Path.Combine(rootDirectory, archive.DirectoryName));
        }

        /// <summary>先完整写到临时目录再改名，中途断电也不会留下看似完整的目录</summary>
        private void Install(PackageArchive archive)
        {
            string target = Path.Combine(rootDirectory, archive.DirectoryName);
            string staging = target + StagingSuffix;
            try
            {
                Retry.WhileOccupied(() => DeleteIfExists(staging));
                archive.ExtractTo(staging);
                // 杀毒软件会立刻扫描刚写好的程序，扫描期间不允许改名
                Retry.WhileOccupied(() =>
                {
                    DeleteIfExists(target);
                    Directory.Move(staging, target);
                });
            }
            catch
            {
                // 磁盘写满时尤其不能把半成品留在那里
                TryRemove(staging);
                throw;
            }
        }

        private static void DeleteIfExists(string directory)
        {
            if (Directory.Exists(directory))
            {
                Directory.Delete(directory, true);
            }
        }
    }
}

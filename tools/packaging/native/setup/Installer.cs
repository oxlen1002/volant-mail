using System;
using System.IO;
using System.Runtime.InteropServices;

namespace VolantMail.Setup
{
    /// <summary>安装、更新与修复。三者步骤相同，只是起点不一样</summary>
    internal sealed class Installer
    {
        public const string DesktopShortcutBlockedNotice = "没能在桌面放快捷方式，可能被安全软件拦下了。";

        private const double BytesPerMegabyte = 1024 * 1024;

        /// <summary>已经装好的版本，没有时为 null</summary>
        public readonly InstallationRecord Existing;
        public readonly long RequiredBytes;

        private readonly SystemLocations locations;

        public Installer(SystemLocations locations)
        {
            this.locations = locations;
            Existing = InstallationRecord.Find(locations);
            using (EmbeddedPackages packages = EmbeddedPackages.Open())
            {
                RequiredBytes = packages.UnpackedBytes;
            }
        }

        public string DefaultDirectory
        {
            get { return Existing == null ? ResolveDirectory(locations.Programs) : Existing.Files.Directory; }
        }

        /// <summary>安全软件常会拦下桌面图标。没有它也能使用，因此不算安装失败，只是告诉用户</summary>
        public bool IsDesktopShortcutBlocked { get; private set; }

        /// <summary>更新时沿用上次的选择，全新安装默认创建</summary>
        public bool IsDesktopShortcutWanted
        {
            get { return Existing == null || new Shortcuts(locations, Existing.Files).IsOnDesktop; }
        }

        public static string FormatMegabytes(long bytes)
        {
            return string.Format("{0:0} MB", bytes / BytesPerMegabyte);
        }

        /// <summary>总是在选定的位置之下使用自己的目录，卸载时才不会碰到别人的文件</summary>
        public static string ResolveDirectory(string selectedDirectory)
        {
            string directory = selectedDirectory.TrimEnd('\\');
            bool isDedicated = string.Equals(Path.GetFileName(directory), BuildInfo.ProductName, StringComparison.OrdinalIgnoreCase);
            return isDedicated ? directory : Path.Combine(directory + "\\", BuildInfo.ProductName);
        }

        public void Install(string directory, bool hasDesktopShortcut, IProgress<SetupProgress> progress)
        {
            EnsureSuitable(directory);
            InstallationFiles files = new InstallationFiles(directory);
            bool isDirectoryCreated = !Directory.Exists(directory);
            try
            {
                EnsureSpace(files);
                Directory.CreateDirectory(directory);
                PlaceFiles(files, progress);
                progress.Report(new SetupProgress("正在创建快捷方式", 1));
                Register(files, hasDesktopShortcut);
                files.RemoveOutdated();
            }
            catch (Exception exception)
            {
                if (isDirectoryCreated)
                {
                    RemoveIncomplete(files);
                }
                string explanation = Explain(exception);
                if (explanation != null)
                {
                    throw new InvalidOperationException(explanation, exception);
                }
                throw;
            }
        }

        /// <summary>把系统的原始错误换成用户能据此行动的说明。其余的错误本身已经说清楚了，返回 null</summary>
        private string Explain(Exception exception)
        {
            if (exception is UnauthorizedAccessException)
            {
                return Existing == null ? "没有写入这个文件夹的权限，请换一个位置。" : "没有写入安装目录的权限。";
            }
            if (exception is FileNotFoundException)
            {
                return "程序文件刚写好就不见了，可能被安全软件拦下了。请先放行再重试。";
            }
            return null;
        }

        private void EnsureSuitable(string directory)
        {
            if (Existing != null && !string.Equals(directory, Existing.Files.Directory, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("已经安装在 " + Existing.Files.Directory + "，要换位置请先卸载。");
            }
            if (string.Equals(directory, PackageStore.PortableDirectory, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("这个位置由免安装版使用，请换一个位置。");
            }
        }

        /// <summary>运行环境很少变化，更新时通常只需要放入程序自己的部分</summary>
        private static void EnsureSpace(InstallationFiles files)
        {
            string root = Path.GetPathRoot(files.Directory);
            // 网络位置没有盘符，查不到剩余空间，交给写入时再判断
            if (root.StartsWith("\\\\", StringComparison.Ordinal))
            {
                return;
            }
            long availableBytes = new DriveInfo(root).AvailableFreeSpace;
            using (EmbeddedPackages packages = EmbeddedPackages.Open())
            {
                long missingBytes = files.Packages.MeasureMissing(packages);
                if (availableBytes < missingBytes)
                {
                    throw new IOException(string.Format("{0} 盘空间不足：还需要 {1}，只剩 {2}。", root.TrimEnd('\\', ':'), FormatMegabytes(missingBytes), FormatMegabytes(availableBytes)));
                }
            }
        }

        /// <summary>新版本先在旁边放好，再让旧版本退出并切换过去，中途失败时旧版本仍然可用</summary>
        private static void PlaceFiles(InstallationFiles files, IProgress<SetupProgress> progress)
        {
            progress.Report(new SetupProgress("正在放入程序文件", 0.7));
            using (EmbeddedPackages packages = EmbeddedPackages.Open())
            {
                files.Packages.Prepare(packages, archive => progress.Report(new SetupProgress("正在放入程序文件", 0.84)));
            }
            if (files.IsRunning)
            {
                progress.Report(new SetupProgress(MaintenanceCommand.QuitDescription, 0.9));
                MaintenanceCommand.Quit(files.Packages.ServiceCommand);
            }
            files.WritePrograms();
        }

        private void Register(InstallationFiles files, bool hasDesktopShortcut)
        {
            Shortcuts shortcuts = new Shortcuts(locations, files);
            // 开始菜单是平时打开程序的入口，缺了它就不能算装好
            if (!TryPlace(shortcuts.AddToStartMenu))
            {
                throw new InvalidOperationException("没能在开始菜单放快捷方式，可能被安全软件拦下了。请先放行再重试。");
            }
            IsDesktopShortcutBlocked = hasDesktopShortcut && !TryPlace(shortcuts.AddToDesktop);
            // 旧名称的图标已经打不开了，清不掉也不影响使用
            TryPlace(shortcuts.RetargetTaskbarPins);
            TryPlace(shortcuts.RemoveRetired);
            InstallationRecord.Save(locations, files, RequiredBytes);
        }

        /// <summary>改动快捷方式时常会被安全软件拦下，返回是否成功</summary>
        private static bool TryPlace(Action place)
        {
            try
            {
                place();
                return true;
            }
            catch (UnauthorizedAccessException)
            {
            }
            catch (IOException)
            {
            }
            catch (COMException)
            {
            }
            return false;
        }

        /// <summary>全新安装中途失败时恢复原状。清不干净也不影响原来的错误提示，下一次安装会接着处理</summary>
        private void RemoveIncomplete(InstallationFiles files)
        {
            try
            {
                Uninstaller.RemoveProgram(files, locations);
            }
            catch (IOException)
            {
            }
            catch (UnauthorizedAccessException)
            {
            }
        }
    }
}

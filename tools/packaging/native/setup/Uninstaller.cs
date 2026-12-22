using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;

namespace VolantMail.Setup
{
    /// <summary>删除程序文件、快捷方式与系统登记。账户与邮件默认保留，由用户决定是否一并清空</summary>
    internal sealed class Uninstaller
    {
        private readonly InstallationFiles files;
        private readonly SystemLocations locations;

        public Uninstaller(string directory, SystemLocations locations)
        {
            files = new InstallationFiles(directory);
            this.locations = locations;
        }

        public bool IsRunning
        {
            get { return files.IsRunning; }
        }

        /// <summary>账户与邮件是否已经清空。清空之后若没能删完程序文件，重试时不必、也可能无法再清空一次</summary>
        public bool HasRemovedData { get; private set; }

        /// <summary>
        /// 运行中的程序不能删除自己，因此先复制到系统的临时目录，由副本完成卸载。
        /// 副本的文件名固定，反复安装卸载也最多留下一个，由系统清理。
        /// </summary>
        public static void StartFromTemporaryCopy(string[] arguments)
        {
            string programPath = Assembly.GetExecutingAssembly().Location;
            string temporaryDirectory = Path.Combine(Path.GetTempPath(), BuildInfo.LatinName);
            string copyPath = Path.Combine(temporaryDirectory, Path.GetFileName(programPath));
            Directory.CreateDirectory(temporaryDirectory);
            try
            {
                File.Copy(programPath, copyPath, true);
            }
            catch (IOException exception)
            {
                throw new InvalidOperationException("卸载程序已经打开了。", exception);
            }
            string[] forwardedArguments = arguments.Concat(new[] { SetupOptions.FormatInstalledAt(Path.GetDirectoryName(programPath)) }).ToArray();
            Process.Start(new ProcessStartInfo
            {
                FileName = copyPath,
                Arguments = string.Join(" ", forwardedArguments.Select(argument => "\"" + argument + "\"")),
                WorkingDirectory = temporaryDirectory,
                UseShellExecute = false,
            }).Dispose();
        }

        /// <summary>登记放在最后删除：前面任何一步失败，用户都还能从“设置 → 应用”里再试一次</summary>
        public static void RemoveProgram(InstallationFiles files, SystemLocations locations)
        {
            Shortcut.DeleteIfPointsTo(locations.DesktopShortcut, files.Launcher);
            Shortcut.DeleteIfPointsTo(locations.StartMenuShortcut, files.Launcher);
            files.RemoveAll();
            InstallationRecord.Delete(locations);
        }

        public void Uninstall(bool isDataRemoved, IProgress<SetupProgress> progress)
        {
            if (isDataRemoved && !HasRemovedData)
            {
                progress.Report(new SetupProgress("正在删除账户与邮件", 0.4));
                MaintenanceCommand.RemoveData(files.Packages.ServiceCommand);
                HasRemovedData = true;
            }
            else if (IsRunning)
            {
                progress.Report(new SetupProgress(MaintenanceCommand.QuitDescription, 0.4));
                MaintenanceCommand.Quit(files.Packages.ServiceCommand);
            }

            progress.Report(new SetupProgress("正在删除程序文件", 1));
            RemoveProgram(files, locations);
        }
    }
}

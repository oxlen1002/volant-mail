using System;
using System.Globalization;
using System.IO;
using Microsoft.Win32;

namespace VolantMail.Setup
{
    /// <summary>登记在系统里的安装信息，也就是“设置 → 应用”里看到的那一项</summary>
    internal sealed class InstallationRecord
    {
        private const string LocationValue = "InstallLocation";
        private const string VersionValue = "DisplayVersion";

        public readonly InstallationFiles Files;
        public readonly string Version;

        private InstallationRecord(InstallationFiles files, string version)
        {
            Files = files;
            Version = version;
        }

        /// <summary>没有安装过，或者程序目录已被手动删掉时返回 null。目录还在但文件不全时仍算装过，重新安装便会在原处修复</summary>
        public static InstallationRecord Find(SystemLocations locations)
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(locations.UninstallKey))
            {
                string directory = key == null ? null : key.GetValue(LocationValue) as string;
                if (string.IsNullOrEmpty(directory) || !Directory.Exists(directory))
                {
                    return null;
                }
                return new InstallationRecord(new InstallationFiles(directory), key.GetValue(VersionValue) as string ?? "旧版本");
            }
        }

        public static void Save(SystemLocations locations, InstallationFiles files, long unpackedBytes)
        {
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(locations.UninstallKey))
            {
                key.SetValue("DisplayName", BuildInfo.ProductName);
                key.SetValue("DisplayIcon", files.Launcher);
                key.SetValue(VersionValue, BuildInfo.Version);
                key.SetValue(LocationValue, files.Directory);
                key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd", CultureInfo.InvariantCulture));
                key.SetValue("EstimatedSize", (int)(unpackedBytes / 1024), RegistryValueKind.DWord);
                key.SetValue("UninstallString", "\"" + files.Uninstaller + "\"");
                key.SetValue("QuietUninstallString", "\"" + files.Uninstaller + "\" --silent");
                key.SetValue("NoModify", 1, RegistryValueKind.DWord);
                key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        public static void Delete(SystemLocations locations)
        {
            Registry.CurrentUser.DeleteSubKeyTree(locations.UninstallKey, false);
        }
    }
}

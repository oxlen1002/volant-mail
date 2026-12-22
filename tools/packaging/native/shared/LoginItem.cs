using System;
using System.IO;
using System.Security;
using Microsoft.Win32;

namespace VolantMail
{
    /// <summary>登录 Windows 后自动在后台启动。登记在当前用户名下，用户在“设置 → 应用 → 启动”里也能看到并关闭</summary>
    internal static class LoginItem
    {
        private const string ValueName = "VolantMail";

        /// <summary>安全软件常会守住这个位置，被拦下时返回 false</summary>
        public static bool TryRegister(SystemLocations locations, string launcherPath)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(locations.LoginItemsKey))
                {
                    key.SetValue(ValueName, FormatCommand(launcherPath));
                    return true;
                }
            }
            catch (UnauthorizedAccessException)
            {
            }
            catch (SecurityException)
            {
            }
            catch (IOException)
            {
            }
            return false;
        }

        public static void Remove(SystemLocations locations)
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(locations.LoginItemsKey, true))
            {
                if (key != null)
                {
                    key.DeleteValue(ValueName, false);
                }
            }
        }

        /// <summary>登记的可能是另一份程序，例如免安装版，卸载时不能一并删掉</summary>
        public static void RemoveIfStarts(SystemLocations locations, string launcherPath)
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(locations.LoginItemsKey))
            {
                string command = key == null ? null : key.GetValue(ValueName) as string;
                if (!string.Equals(command, FormatCommand(launcherPath), StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }
            }
            Remove(locations);
        }

        private static string FormatCommand(string launcherPath)
        {
            return "\"" + launcherPath + "\" " + ServiceCommand.HeadlessArgument;
        }
    }
}

using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

namespace VolantMail.Setup
{
    /// <summary>单个快捷方式文件的读写</summary>
    internal static class Shortcut
    {
        private const int MaxPathLength = 1024;

        public static void Create(string shortcutPath, string targetPath)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(shortcutPath));
            IShellLink link = (IShellLink)new ShellLink();
            link.SetPath(targetPath);
            link.SetDescription(BuildInfo.Description);
            link.SetIconLocation(targetPath, 0);
            link.SetWorkingDirectory(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
            TaskbarIdentity.ApplyToShortcut(link);
            ((IPersistFile)link).Save(shortcutPath, true);
        }

        /// <summary>同名的快捷方式可能指向别处，例如用户自己建的，那样就不能删</summary>
        public static void DeleteIfPointsTo(string shortcutPath, string targetPath)
        {
            if (PointsTo(shortcutPath, targetPath))
            {
                File.Delete(shortcutPath);
            }
        }

        public static bool PointsTo(string shortcutPath, string targetPath)
        {
            if (!File.Exists(shortcutPath))
            {
                return false;
            }
            IShellLink link = (IShellLink)new ShellLink();
            ((IPersistFile)link).Load(shortcutPath, 0);
            StringBuilder currentTarget = new StringBuilder(MaxPathLength);
            link.GetPath(currentTarget, currentTarget.Capacity, IntPtr.Zero, 0);
            return string.Equals(currentTarget.ToString(), targetPath, StringComparison.OrdinalIgnoreCase);
        }

        [ComImport]
        [Guid("00021401-0000-0000-C000-000000000046")]
        private class ShellLink
        {
        }

        /// <summary>系统接口按顺序匹配，用不到的方法也必须原样列出</summary>
        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("000214F9-0000-0000-C000-000000000046")]
        private interface IShellLink
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int capacity, IntPtr findData, uint options);
            void GetIDList(out IntPtr identifiers);
            void SetIDList(IntPtr identifiers);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder description, int capacity);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string description);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder directory, int capacity);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string directory);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder arguments, int capacity);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string arguments);
            void GetHotkey(out short hotkey);
            void SetHotkey(short hotkey);
            void GetShowCmd(out int showCommand);
            void SetShowCmd(int showCommand);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int capacity, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
            void Resolve(IntPtr window, uint options);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
        }
    }
}

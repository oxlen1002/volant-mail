using System;
using System.Runtime.InteropServices;

namespace VolantMail.Setup
{
    /// <summary>系统自带的“选择文件夹”对话框。.NET 自带的那个是旧式的树形列表，用起来很不方便</summary>
    internal static class FolderPicker
    {
        private const uint PickFolders = 0x20;
        private const uint FileSystemOnly = 0x40;
        private const uint FileSystemPath = 0x80058000;
        private const int Cancelled = unchecked((int)0x800704C7);

        /// <summary>用户取消时返回 null</summary>
        public static string Pick(IntPtr owner, string title)
        {
            IFileDialog dialog = (IFileDialog)new FileOpenDialog();
            dialog.SetOptions(PickFolders | FileSystemOnly);
            dialog.SetTitle(title);
            int result = dialog.Show(owner);
            if (result == Cancelled)
            {
                return null;
            }
            Marshal.ThrowExceptionForHR(result);
            IShellItem selection;
            dialog.GetResult(out selection);
            string path;
            selection.GetDisplayName(FileSystemPath, out path);
            return path;
        }

        [ComImport]
        [Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
        private class FileOpenDialog
        {
        }

        /// <summary>系统接口按顺序匹配，用不到的方法也必须占住位置</summary>
        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
        private interface IFileDialog
        {
            [PreserveSig]
            int Show(IntPtr owner);
            void SetFileTypes(uint count, IntPtr filters);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem folder);
            void SetFolder(IShellItem folder);
            void GetFolder(out IShellItem folder);
            void GetCurrentSelection(out IShellItem selection);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string fileName);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string fileName);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void GetResult(out IShellItem result);
        }

        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
        private interface IShellItem
        {
            void BindToHandler(IntPtr context, ref Guid handler, ref Guid requested, out IntPtr result);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        }
    }
}

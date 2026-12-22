using System;
using System.Runtime.InteropServices;

namespace VolantMail
{
    /// <summary>
    /// 任务栏按“应用标识”认人：标识相同的窗口与快捷方式归为同一个应用，固定到任务栏时也据此决定图标与启动方式。
    /// 应用窗口由 Edge 显示，不说明的话，固定下来的会是 Edge 和一个已经失效的地址。
    /// </summary>
    internal static class TaskbarIdentity
    {
        public const string ApplicationId = "VolantMail";

        private static readonly Guid ApplicationProperties = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
        private static readonly PropertyKey ApplicationIdKey = new PropertyKey(ApplicationProperties, 5);
        private static readonly PropertyKey RelaunchCommandKey = new PropertyKey(ApplicationProperties, 2);
        private static readonly PropertyKey RelaunchIconKey = new PropertyKey(ApplicationProperties, 3);
        private static readonly PropertyKey RelaunchNameKey = new PropertyKey(ApplicationProperties, 4);

        /// <summary>让这个窗口在任务栏上属于本应用，固定之后从 launcherPath 重新启动</summary>
        public static void ApplyToWindow(IntPtr window, string launcherPath)
        {
            Guid storeInterface = typeof(IPropertyStore).GUID;
            IPropertyStore store;
            // 窗口可能刚好被用户关掉了，此时没有什么需要设置
            if (SHGetPropertyStoreForWindow(window, ref storeInterface, out store) != 0)
            {
                return;
            }
            try
            {
                SetText(store, ApplicationIdKey, ApplicationId);
                SetText(store, RelaunchIconKey, launcherPath + ",0");
                // 启动方式与名称必须成对设置，缺一不可
                SetText(store, RelaunchCommandKey, "\"" + launcherPath + "\"");
                SetText(store, RelaunchNameKey, BuildInfo.ProductName);
                store.Commit();
            }
            catch (COMException)
            {
            }
            finally
            {
                Marshal.ReleaseComObject(store);
            }
        }

        /// <summary>快捷方式使用同一个标识，从它启动后，任务栏上高亮的就是它自己</summary>
        public static void ApplyToShortcut(object shellLink)
        {
            IPropertyStore store = (IPropertyStore)shellLink;
            SetText(store, ApplicationIdKey, ApplicationId);
            store.Commit();
        }

        private static void SetText(IPropertyStore store, PropertyKey key, string text)
        {
            using (PropertyText value = new PropertyText(text))
            {
                store.SetValue(ref key, value);
            }
        }

        [DllImport("shell32.dll")]
        private static extern int SHGetPropertyStoreForWindow(IntPtr window, ref Guid interfaceId, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);

        [StructLayout(LayoutKind.Sequential, Pack = 4)]
        private struct PropertyKey
        {
            private readonly Guid format;
            private readonly int index;

            public PropertyKey(Guid format, int index)
            {
                this.format = format;
                this.index = index;
            }
        }

        /// <summary>系统的 PROPVARIANT，这里只用来传递文字</summary>
        [StructLayout(LayoutKind.Sequential)]
        private sealed class PropertyText : IDisposable
        {
            private const short UnicodeText = 31;

            private readonly short type = UnicodeText;
            private readonly short reservedFirst = 0;
            private readonly short reservedSecond = 0;
            private readonly short reservedThird = 0;
            private IntPtr text;
            private readonly IntPtr unused = IntPtr.Zero;

            public PropertyText(string text)
            {
                this.text = Marshal.StringToCoTaskMemUni(text);
            }

            public void Dispose()
            {
                Marshal.FreeCoTaskMem(text);
                text = IntPtr.Zero;
            }
        }

        /// <summary>系统接口按顺序匹配，用不到的方法也必须原样列出</summary>
        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
        private interface IPropertyStore
        {
            void GetCount(out uint count);
            void GetAt(uint position, out PropertyKey key);
            void GetValue(ref PropertyKey key, [Out] PropertyText value);
            void SetValue(ref PropertyKey key, [In] PropertyText value);
            void Commit();
        }
    }
}

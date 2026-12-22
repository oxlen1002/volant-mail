using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 使用某个资料目录的浏览器，以及它显示在桌面上的窗口。
    /// 资料目录只给应用窗口使用，因此找到的都是自己的窗口，不会碰到用户平时浏览网页的那些。
    /// </summary>
    internal sealed class BrowserWindows
    {
        /// <summary>Edge 与 Chrome 都用它接收“再打开一个窗口”的请求，标题就是资料目录，见 Chromium 的 process_singleton_win.cc</summary>
        private const string RendezvousWindowClass = "Chrome_MessageWindow";
        private const string AppWindowClass = "Chrome_WidgetWin_1";
        private const int MaxClassNameLength = 256;
        private const int CloseMessage = 0x0010;
        private const int RestoreCommand = 9;

        private static readonly IntPtr MessageOnlyParent = new IntPtr(-3);

        private readonly string profileDirectory;

        public BrowserWindows(string profileDirectory)
        {
            this.profileDirectory = profileDirectory;
        }

        /// <summary>浏览器主进程的编号，没有运行时为 0</summary>
        public int FindProcessId()
        {
            IntPtr rendezvousWindow = FindWindowEx(MessageOnlyParent, IntPtr.Zero, RendezvousWindowClass, profileDirectory);
            return rendezvousWindow == IntPtr.Zero ? 0 : GetProcessId(rendezvousWindow);
        }

        /// <summary>按从前到后的顺序列出。最小化的窗口也算在内</summary>
        public IList<IntPtr> FindAll()
        {
            List<IntPtr> windows = new List<IntPtr>();
            int processId = FindProcessId();
            if (processId != 0)
            {
                EnumWindows((window, parameter) =>
                {
                    if (IsWindowVisible(window) && GetProcessId(window) == processId && GetClassName(window) == AppWindowClass && GetWindowTextLength(window) > 0)
                    {
                        windows.Add(window);
                    }
                    return true;
                }, IntPtr.Zero);
            }
            return windows;
        }

        /// <summary>用户正看着应用窗口，不必再用通知打扰</summary>
        public bool IsInForeground
        {
            get
            {
                int processId = FindProcessId();
                return processId != 0 && GetProcessId(GetForegroundWindow()) == processId;
            }
        }

        public static void Activate(IntPtr window)
        {
            if (IsIconic(window))
            {
                ShowWindow(window, RestoreCommand);
            }
            SetForegroundWindow(window);
        }

        /// <summary>与用户点关闭按钮相同，浏览器会照常保存窗口的位置与没写完的内容</summary>
        public static void RequestClose(IntPtr window)
        {
            PostMessage(window, CloseMessage, IntPtr.Zero, IntPtr.Zero);
        }

        /// <summary>把“可以显示在最前面”的资格交给刚启动的浏览器。用户点的是托盘图标，资格原本在本程序手里</summary>
        public static void GrantForeground(int processId)
        {
            AllowSetForegroundWindow(processId);
        }

        private static int GetProcessId(IntPtr window)
        {
            int processId;
            GetWindowThreadProcessId(window, out processId);
            return processId;
        }

        private static string GetClassName(IntPtr window)
        {
            StringBuilder name = new StringBuilder(MaxClassNameLength);
            GetClassName(window, name, name.Capacity);
            return name.ToString();
        }

        private delegate bool WindowVisitor(IntPtr window, IntPtr parameter);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr previous, string className, string title);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(WindowVisitor visitor, IntPtr parameter);

        [DllImport("user32.dll")]
        private static extern int GetWindowThreadProcessId(IntPtr window, out int processId);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr window, int command);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr window);

        [DllImport("user32.dll")]
        private static extern bool AllowSetForegroundWindow(int processId);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr window, int message, IntPtr firstParameter, IntPtr secondParameter);
    }
}

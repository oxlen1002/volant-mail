using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

namespace VolantMail.Verification
{
    /// <summary>查看与操作当前桌面上由 Edge 或 Chrome 显示的窗口。这个桌面上只有成品打开的那些</summary>
    internal static class ApplicationWindows
    {
        private const string BrowserWindowClass = "Chrome_WidgetWin_1";
        private const int MaxTextLength = 512;
        private const int CloseMessage = 0x0010;

        public static void Execute(string action, int[] bounds)
        {
            foreach (IntPtr window in FindAll())
            {
                switch (action)
                {
                    case "list":
                        Print(window);
                        break;
                    case "move":
                        MoveWindow(window, bounds[0], bounds[1], bounds[2], bounds[3], true);
                        break;
                    case "close":
                        PostMessage(window, CloseMessage, IntPtr.Zero, IntPtr.Zero);
                        break;
                    default:
                        throw new ArgumentException("无法识别的操作：" + action);
                }
            }
        }

        private static IList<IntPtr> FindAll()
        {
            List<IntPtr> windows = new List<IntPtr>();
            EnumWindows((window, parameter) =>
            {
                if (IsWindowVisible(window) && ReadText(window, GetClassName) == BrowserWindowClass && ReadText(window, GetWindowText).Length > 0)
                {
                    windows.Add(window);
                }
                return true;
            }, IntPtr.Zero);
            return windows;
        }

        private static void Print(IntPtr window)
        {
            Edges edges;
            if (!GetWindowRect(window, out edges))
            {
                throw new Win32Exception();
            }
            // 直接写入 UTF-8，不受系统代码页影响
            byte[] line = Encoding.UTF8.GetBytes(string.Join("\t", edges.Left, edges.Top, edges.Right - edges.Left, edges.Bottom - edges.Top, ReadText(window, GetWindowText)) + "\n");
            Console.OpenStandardOutput().Write(line, 0, line.Length);
        }

        private static string ReadText(IntPtr window, TextReader read)
        {
            StringBuilder text = new StringBuilder(MaxTextLength);
            read(window, text, text.Capacity);
            return text.ToString();
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct Edges
        {
            public int Left, Top, Right, Bottom;
        }

        private delegate int TextReader(IntPtr window, StringBuilder text, int capacity);

        private delegate bool WindowVisitor(IntPtr window, IntPtr parameter);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(WindowVisitor visitor, IntPtr parameter);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr window);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr window, StringBuilder title, int capacity);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetWindowRect(IntPtr window, out Edges edges);

        [DllImport("user32.dll")]
        private static extern bool MoveWindow(IntPtr window, int left, int top, int width, int height, bool isRepainted);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr window, int message, IntPtr firstParameter, IntPtr secondParameter);
    }
}

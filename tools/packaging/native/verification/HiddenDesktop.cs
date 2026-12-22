using System;
using System.ComponentModel;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;

namespace VolantMail.Verification
{
    /// <summary>
    /// 一个不显示的桌面。自检时成品在上面运行，窗口、托盘图标与通知都不会打扰正在使用电脑的人。用法：
    /// HiddenDesktop.exe 桌面名称 run 程序 [参数…]　运行程序，转交它的输出与退出码。由它启动的其他程序也在同一个桌面上
    /// HiddenDesktop.exe 桌面名称 list　　　　　　　列出应用窗口，每行一个：左、上、宽、高与标题，以制表符分隔
    /// HiddenDesktop.exe 桌面名称 move 左 上 宽 高　移动应用窗口
    /// HiddenDesktop.exe 桌面名称 close　　　　　　 关闭应用窗口，与用户点关闭按钮相同
    /// </summary>
    internal static class HiddenDesktop
    {
        private const uint AllAccess = 0x10000000;
        private const int UseStandardHandles = 0x100;
        private const uint WaitForever = 0xFFFFFFFF;
        private const int OutputHandle = -11;
        private const int ErrorHandle = -12;

        private static int Main(string[] arguments)
        {
            string desktopName = arguments[0];
            string[] parameters = arguments.Skip(2).ToArray();
            // 句柄留到本进程结束：没有任何程序使用时，桌面会自动消失
            IntPtr desktop = CreateDesktop(desktopName, IntPtr.Zero, IntPtr.Zero, 0, AllAccess, IntPtr.Zero);
            Ensure(desktop != IntPtr.Zero);
            if (arguments[1] == "run")
            {
                return Run(desktopName, parameters);
            }
            Ensure(SetThreadDesktop(desktop));
            ApplicationWindows.Execute(arguments[1], parameters.Select(int.Parse).ToArray());
            return 0;
        }

        private static int Run(string desktopName, string[] program)
        {
            StartupInfo startup = new StartupInfo
            {
                Size = Marshal.SizeOf(typeof(StartupInfo)),
                Desktop = desktopName,
                Flags = UseStandardHandles,
                StandardOutput = GetStdHandle(OutputHandle),
                StandardError = GetStdHandle(ErrorHandle),
            };
            ProcessInformation process;
            StringBuilder commandLine = new StringBuilder(string.Join(" ", program.Select(Quote)));
            Ensure(CreateProcess(null, commandLine, IntPtr.Zero, IntPtr.Zero, true, 0, IntPtr.Zero, null, ref startup, out process));
            WaitForSingleObject(process.Handle, WaitForever);
            int exitCode;
            GetExitCodeProcess(process.Handle, out exitCode);
            return exitCode;
        }

        /// <summary>紧邻引号的反斜杠要加倍，否则会被当作转义</summary>
        private static string Quote(string argument)
        {
            StringBuilder quoted = new StringBuilder("\"");
            int backslashCount = 0;
            foreach (char character in argument)
            {
                if (character == '"')
                {
                    quoted.Append('\\', backslashCount + 1);
                }
                backslashCount = character == '\\' ? backslashCount + 1 : 0;
                quoted.Append(character);
            }
            return quoted.Append('\\', backslashCount).Append('"').ToString();
        }

        private static void Ensure(bool isSuccessful)
        {
            if (!isSuccessful)
            {
                throw new Win32Exception();
            }
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct StartupInfo
        {
            public int Size;
            public string Reserved;
            public string Desktop;
            public string Title;
            public int X, Y, Width, Height, CharacterColumns, CharacterRows, FillAttribute;
            public int Flags;
            public short ShowCommand, ReservedLength;
            public IntPtr ReservedData;
            public IntPtr StandardInput;
            public IntPtr StandardOutput;
            public IntPtr StandardError;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ProcessInformation
        {
            public IntPtr Handle;
            public IntPtr MainThread;
            public int ProcessId;
            public int MainThreadId;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint options, uint access, IntPtr attributes);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetThreadDesktop(IntPtr desktop);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CreateProcess(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, uint options, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation process);

        [DllImport("kernel32.dll")]
        private static extern IntPtr GetStdHandle(int kind);

        [DllImport("kernel32.dll")]
        private static extern uint WaitForSingleObject(IntPtr handle, uint timeoutMs);

        [DllImport("kernel32.dll")]
        private static extern bool GetExitCodeProcess(IntPtr process, out int exitCode);
    }
}

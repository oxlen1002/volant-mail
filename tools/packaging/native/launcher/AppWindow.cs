using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 应用窗口的打开、唤起与关闭。窗口由浏览器显示，可能由本进程打开，也可能由用户再次双击的那个进程打开，
    /// 因此一律以桌面上实际看到的为准，不依赖是谁启动的。只在界面线程上使用。
    /// </summary>
    internal sealed class AppWindow : IDisposable
    {
        private const int CheckIntervalMs = 50;
        /// <summary>已经答复过、浏览器却还没有画出窗口时，不必再看得那么勤</summary>
        private const int SlowCheckIntervalMs = 1000;
        /// <summary>必须短于服务等待答复的时间，见 apps/server/src/desktop/desktop-host.ts</summary>
        private const int AnswerTimeoutMs = 15000;

        private readonly BrowserWindows windows;
        private readonly HashSet<IntPtr> leftovers = new HashSet<IntPtr>();
        private readonly Timer openingTimer = new Timer();
        private readonly Stopwatch openingClock = new Stopwatch();
        private bool isAnswered;
        private bool isCloseRequested;
        private int trackedProcessId;

        public AppWindow(BrowserWindows windows)
        {
            this.windows = windows;
            openingTimer.Tick += (sender, eventArguments) => CheckOpening();
        }

        /// <summary>打开的结果：窗口已经出现，或者打不开</summary>
        public event Action<bool> Answered = delegate { };

        /// <summary>窗口刚刚出现在桌面上</summary>
        public event Action Appeared = delegate { };

        /// <summary>所有窗口都已关闭</summary>
        public event Action Closed = delegate { };

        public bool IsOpen
        {
            get { return FindCurrent().Count > 0; }
        }

        private bool IsOpening
        {
            get { return openingTimer.Enabled; }
        }

        /// <summary>已有窗口时唤到最前，否则打开一个</summary>
        public void Show(string browserPath, string[] arguments)
        {
            IntPtr current = FindCurrent().FirstOrDefault();
            if (current != IntPtr.Zero)
            {
                BrowserWindows.Activate(current);
            }
            else if (!IsOpening && !TryStartBrowser(browserPath, arguments))
            {
                Answered(false);
                return;
            }
            Watch();
        }

        /// <summary>等窗口出现，之后一直留意到它关闭</summary>
        public void Watch()
        {
            isAnswered = false;
            openingClock.Restart();
            openingTimer.Interval = CheckIntervalMs;
            openingTimer.Start();
            CheckOpening();
        }

        /// <summary>请所有窗口关闭，关完之后通知；本来就没有窗口时立即通知</summary>
        public void Close()
        {
            isCloseRequested = true;
            IList<IntPtr> opened = windows.FindAll();
            if (opened.Count > 0)
            {
                TrackBrowser();
                foreach (IntPtr window in opened)
                {
                    BrowserWindows.RequestClose(window);
                }
            }
            else if (!IsOpening)
            {
                Closed();
            }
        }

        /// <summary>服务刚启动时，桌面上若已有窗口，一定是上一次没能正常退出留下的。它连着的服务已经不在，关掉重开才能用</summary>
        public void DiscardLeftovers()
        {
            foreach (IntPtr window in windows.FindAll())
            {
                leftovers.Add(window);
                BrowserWindows.RequestClose(window);
            }
        }

        public void Dispose()
        {
            openingTimer.Dispose();
        }

        private IList<IntPtr> FindCurrent()
        {
            return windows.FindAll().Where(window => !leftovers.Contains(window)).ToList();
        }

        private void CheckOpening()
        {
            if (FindCurrent().Count > 0)
            {
                openingTimer.Stop();
                HandleAppeared();
            }
            else if (openingClock.ElapsedMilliseconds >= AnswerTimeoutMs)
            {
                HandleDelay();
            }
        }

        private void HandleAppeared()
        {
            // 打开途中用户已经选择了退出
            if (isCloseRequested)
            {
                Close();
                return;
            }
            TrackBrowser();
            Appeared();
            Answer(true);
        }

        /// <summary>浏览器已经在运行、只是还没有画出窗口时继续等：慢的电脑上，第一次启动可能要很久</summary>
        private void HandleDelay()
        {
            if (windows.FindProcessId() != 0)
            {
                Answer(true);
                openingTimer.Interval = SlowCheckIntervalMs;
                return;
            }
            openingTimer.Stop();
            if (isAnswered)
            {
                Closed();
            }
            Answer(false);
        }

        private void Answer(bool isShown)
        {
            if (!isAnswered)
            {
                isAnswered = true;
                Answered(isShown);
            }
        }

        /// <summary>最后一个窗口关闭后浏览器随即退出，此时窗口的位置也已经存好</summary>
        private async void TrackBrowser()
        {
            int processId = windows.FindProcessId();
            if (processId == 0 || processId == trackedProcessId)
            {
                return;
            }
            trackedProcessId = processId;
            await WaitForExitAsync(processId);
            // 窗口关掉后马上又打开时，会换成另一个浏览器进程，以新的为准
            if (trackedProcessId != processId)
            {
                return;
            }
            trackedProcessId = 0;
            if (FindCurrent().Count > 0)
            {
                TrackBrowser();
            }
            else if (!IsOpening)
            {
                Closed();
            }
        }

        private static Task WaitForExitAsync(int processId)
        {
            TaskCompletionSource<bool> exit = new TaskCompletionSource<bool>();
            try
            {
                Process process = Process.GetProcessById(processId);
                process.Exited += (sender, eventArguments) =>
                {
                    process.Dispose();
                    exit.TrySetResult(true);
                };
                process.EnableRaisingEvents = true;
            }
            catch (ArgumentException)
            {
                // 刚好已经退出
                exit.TrySetResult(true);
            }
            catch (InvalidOperationException)
            {
                exit.TrySetResult(true);
            }
            catch (Win32Exception)
            {
                // 没有权限留意它的退出。服务仍能从界面断开得知窗口已经关闭，只是慢几秒
            }
            return exit.Task;
        }

        private static bool TryStartBrowser(string browserPath, string[] arguments)
        {
            try
            {
                ProcessStartInfo startInfo = new ProcessStartInfo { FileName = browserPath, Arguments = CommandLine.Join(arguments), UseShellExecute = false };
                using (Process browser = Process.Start(startInfo))
                {
                    BrowserWindows.GrantForeground(browser.Id);
                }
                return true;
            }
            catch (Win32Exception)
            {
                // 被安全软件或系统策略拦下，服务会改用默认浏览器
                return false;
            }
        }
    }
}

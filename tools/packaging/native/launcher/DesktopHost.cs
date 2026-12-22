using System;
using System.Diagnostics;
using System.Windows.Forms;
using Microsoft.Win32;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 服务在桌面上的代表：窗口、托盘图标与系统通知。何时做、做什么都由服务决定，
    /// 这里只负责做好，并把用户的操作转告给它。服务退出时随之结束。
    /// </summary>
    internal sealed class DesktopHost : IDisposable
    {
        /// <summary>刚启动就崩溃时，重新启动也没有用，只会反复下去</summary>
        private static readonly TimeSpan MinimumRunBeforeRestart = TimeSpan.FromMinutes(10);

        private readonly LocalService service;
        private readonly BrowserWindows windows;
        private readonly AppWindow appWindow;
        /// <summary>只有常驻的才有。用户再次双击时启动的那个只负责打开窗口，随即结束</summary>
        private readonly WindowBranding windowBranding;
        private readonly TrayIcon trayIcon;
        private readonly Stopwatch runningClock = Stopwatch.StartNew();
        private bool isSessionEnding;

        public DesktopHost(LocalService service)
        {
            this.service = service;
            windows = new BrowserWindows(service.Greeting.ProfileDirectory);
            appWindow = new AppWindow(windows);
            appWindow.Answered += isShown =>
            {
                service.Report(HostReport.WindowShown(isShown));
                WindowSettled();
            };
            appWindow.Closed += () => service.Report(HostReport.WindowsClosed);
            if (service.Greeting.IsResident)
            {
                appWindow.DiscardLeftovers();
                windowBranding = new WindowBranding(windows);
                appWindow.Appeared += windowBranding.Apply;
                trayIcon = new TrayIcon(service.Report);
                SystemEvents.SessionEnding += HandleSessionEnding;
            }
        }

        /// <summary>应用窗口已经出现，或者确定打不开</summary>
        public event Action WindowSettled = delegate { };

        /// <summary>服务已经退出，没有留下来的必要</summary>
        public event Action Finished = delegate { };

        private bool IsResident
        {
            get { return trayIcon != null; }
        }

        public void Listen()
        {
            service.Listen(Execute, HandleServiceExit);
        }

        public void Dispose()
        {
            appWindow.Dispose();
            if (IsResident)
            {
                SystemEvents.SessionEnding -= HandleSessionEnding;
                windowBranding.Dispose();
                trayIcon.Dispose();
            }
        }

        private void Execute(HostInstruction instruction)
        {
            switch (instruction.Type)
            {
                case HostInstruction.ShowWindow:
                    appWindow.Show(instruction.BrowserPath, instruction.Arguments);
                    break;
                case HostInstruction.WatchWindow:
                    appWindow.Watch();
                    break;
                case HostInstruction.CloseWindows:
                    appWindow.Close();
                    break;
                case HostInstruction.UpdateTray:
                    trayIcon.Update(instruction.UnreadCount, instruction.StatusText);
                    break;
                case HostInstruction.Notify:
                    Notify(instruction);
                    break;
                case HostInstruction.SetLoginItem:
                    SetLoginItem(instruction.IsEnabled);
                    break;
            }
        }

        /// <summary>用户正看着窗口时，界面里已经有同样的内容，不再打扰</summary>
        private void Notify(HostInstruction instruction)
        {
            if (!windows.IsInForeground)
            {
                trayIcon.Notify(instruction.Title, instruction.Text, instruction.MessageId);
            }
        }

        private void SetLoginItem(bool isEnabled)
        {
            SystemLocations locations = SystemLocations.Resolve();
            if (!isEnabled)
            {
                LoginItem.Remove(locations);
            }
            else if (!LoginItem.TryRegister(locations, Application.ExecutablePath))
            {
                trayIcon.Notify("没能设置开机启动", "可能被安全软件拦下了。请先放行，再到“设置 → 通用”里重新打开。", null);
            }
        }

        private void HandleSessionEnding(object sender, SessionEndingEventArgs eventArguments)
        {
            isSessionEnding = true;
        }

        /// <summary>连续运行很久之后意外崩溃时重新启动，否则托盘图标不声不响地消失，用户不知道已经收不到信</summary>
        private void HandleServiceExit(int exitCode)
        {
            if (IsResident && exitCode != 0 && !isSessionEnding && runningClock.Elapsed > MinimumRunBeforeRestart)
            {
                Process.Start(Application.ExecutablePath, appWindow.IsOpen ? "" : ServiceCommand.HeadlessArgument).Dispose();
            }
            Finished();
        }
    }
}

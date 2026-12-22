using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 让浏览器显示的窗口在任务栏上成为 Volant Mail 自己：与快捷方式是同一个应用、用同一个图标。
    /// 图标属于设置它的进程，进程结束就会失效，因此只能由常驻的那个来设置。
    /// </summary>
    internal sealed class WindowBranding : IDisposable
    {
        private const int SetIconMessage = 0x0080;
        private const uint NameChangeEvent = 0x800C;
        private const uint OutOfContext = 0;
        /// <summary>浏览器每次更换标题，都会把图标换回它自己缩放的那一张，等它换完再设置</summary>
        private const int TitleSettleMs = 150;
        /// <summary>网页图标要等页面加载完才到，那时标题未必再变</summary>
        private const int PageLoadMs = 1500;

        private static readonly IntPtr SmallIconSlot = IntPtr.Zero;
        private static readonly IntPtr LargeIconSlot = new IntPtr(1);

        private readonly BrowserWindows windows;
        private readonly Icon smallIcon = BrandIcon.LoadSmall();
        private readonly Icon largeIcon = BrandIcon.LoadLarge();
        private readonly Timer titleTimer = new Timer { Interval = TitleSettleMs };
        private readonly Timer pageLoadTimer = new Timer { Interval = PageLoadMs };
        /// <summary>系统只持有函数地址，必须由这里保持引用</summary>
        private readonly EventVisitor nameChangeVisitor;
        private IntPtr nameChangeHook;

        public WindowBranding(BrowserWindows windows)
        {
            this.windows = windows;
            nameChangeVisitor = HandleNameChange;
            titleTimer.Tick += (sender, eventArguments) => ApplyIconsOnce(titleTimer);
            pageLoadTimer.Tick += (sender, eventArguments) => ApplyIconsOnce(pageLoadTimer);
        }

        /// <summary>窗口出现后调用</summary>
        public void Apply()
        {
            foreach (IntPtr window in windows.FindAll())
            {
                TaskbarIdentity.ApplyToWindow(window, Application.ExecutablePath);
            }
            ApplyIcons();
            pageLoadTimer.Start();
            StopWatchingTitles();
            nameChangeHook = SetWinEventHook(NameChangeEvent, NameChangeEvent, IntPtr.Zero, nameChangeVisitor, windows.FindProcessId(), 0, OutOfContext);
        }

        public void Dispose()
        {
            StopWatchingTitles();
            titleTimer.Dispose();
            pageLoadTimer.Dispose();
        }

        /// <summary>网页里的元素也会触发，只关心窗口自己的标题</summary>
        private void HandleNameChange(IntPtr hook, uint eventType, IntPtr window, int objectId, int childId, uint threadId, uint time)
        {
            if (objectId == 0 && childId == 0)
            {
                titleTimer.Stop();
                titleTimer.Start();
            }
        }

        private void ApplyIconsOnce(Timer timer)
        {
            timer.Stop();
            ApplyIcons();
        }

        /// <summary>只投递、不等待：浏览器正忙时不能把托盘也拖住</summary>
        private void ApplyIcons()
        {
            foreach (IntPtr window in windows.FindAll())
            {
                PostMessage(window, SetIconMessage, SmallIconSlot, smallIcon.Handle);
                PostMessage(window, SetIconMessage, LargeIconSlot, largeIcon.Handle);
            }
        }

        private void StopWatchingTitles()
        {
            if (nameChangeHook != IntPtr.Zero)
            {
                UnhookWinEvent(nameChangeHook);
                nameChangeHook = IntPtr.Zero;
            }
        }

        private delegate void EventVisitor(IntPtr hook, uint eventType, IntPtr window, int objectId, int childId, uint threadId, uint time);

        [DllImport("user32.dll")]
        private static extern IntPtr SetWinEventHook(uint firstEvent, uint lastEvent, IntPtr module, EventVisitor visitor, int processId, uint threadId, uint options);

        [DllImport("user32.dll")]
        private static extern bool UnhookWinEvent(IntPtr hook);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr window, int message, IntPtr firstParameter, IntPtr secondParameter);
    }
}

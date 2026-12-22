using System;
using System.Drawing;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>任务栏右侧的图标：显示未读数与连接状态，弹出系统通知，并转告用户在它上面的操作</summary>
    internal sealed class TrayIcon : IDisposable
    {
        /// <summary>系统对各处文字的长度限制，超出会报错或被截断</summary>
        private const int MaxTooltipLength = 63;
        private const int MaxNoticeTitleLength = 63;
        private const int MaxNoticeTextLength = 255;

        private readonly Icon normalIcon = BrandIcon.LoadSmall();
        private readonly Icon unreadIcon = BrandIcon.LoadSmallWithBadge();
        private readonly NotifyIcon notifyIcon;
        private readonly TrayMenu menu;
        /// <summary>系统同一时间只显示一条通知，点击的总是最近的那一条</summary>
        private long? noticedMessageId;

        public TrayIcon(Action<HostReport> report)
        {
            menu = new TrayMenu(report);
            notifyIcon = new NotifyIcon { Icon = normalIcon, Text = BuildInfo.ProductName, ContextMenuStrip = menu };
            notifyIcon.MouseClick += (sender, click) =>
            {
                if (click.Button == MouseButtons.Left)
                {
                    report(HostReport.Open(null));
                }
            };
            notifyIcon.BalloonTipClicked += (sender, eventArguments) => report(HostReport.Open(noticedMessageId));
            notifyIcon.Visible = true;
        }

        public void Update(int unreadCount, string statusText)
        {
            notifyIcon.Icon = unreadCount > 0 ? unreadIcon : normalIcon;
            notifyIcon.Text = Shorten(BuildInfo.ProductName + "\n" + statusText, MaxTooltipLength);
            menu.StatusText = statusText;
        }

        public void Notify(string title, string text, long? messageId)
        {
            noticedMessageId = messageId;
            // 显示多久由系统的设置决定，这里的时长已不起作用
            notifyIcon.ShowBalloonTip(0, Shorten(title, MaxNoticeTitleLength), Shorten(text, MaxNoticeTextLength), ToolTipIcon.None);
        }

        /// <summary>不先移除的话，图标会一直留在那里，直到鼠标经过才消失</summary>
        public void Dispose()
        {
            notifyIcon.Dispose();
            menu.Dispose();
        }

        /// <summary>截断处若是表情符号的一半，要连同前一半一起去掉</summary>
        private static string Shorten(string text, int maxLength)
        {
            if (text.Length <= maxLength)
            {
                return text;
            }
            int length = maxLength - 1;
            return text.Substring(0, char.IsHighSurrogate(text[length - 1]) ? length - 1 : length) + "…";
        }
    }
}

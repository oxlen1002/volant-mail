using System;
using System.ComponentModel;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;
using System.Windows.Forms.Layout;

namespace VolantMail.Launcher
{
    /// <summary>托盘图标的右键菜单</summary>
    internal sealed class TrayMenu : ContextMenuStrip
    {
        private const int DesignWidth = 264;
        private const int ItemHeight = 34;
        private const int SeparatorHeight = 11;
        private const int TextPadding = 14;
        private const int EdgePadding = 6;
        private const float TextSize = 13;
        private const float DefaultDpi = 96f;

        private readonly TrayMenuLayout layout = new TrayMenuLayout();
        private readonly Action<HostReport> report;
        private readonly TrayMenuHeader header;
        private readonly TrayMenuRenderer renderer;
        private readonly float scale;

        public TrayMenu(Action<HostReport> report)
        {
            this.report = report;
            using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero))
            {
                scale = screen.DpiX / DefaultDpi;
            }
            renderer = new TrayMenuRenderer(scale);
            header = new TrayMenuHeader(DesignWidth, scale);
            Renderer = renderer;
            ShowImageMargin = false;
            Font = new Font("Microsoft YaHei UI", TextSize * scale, FontStyle.Regular, GraphicsUnit.Pixel);

            Items.Add(header);
            Items.Add(CreateSpacer(EdgePadding));
            Items.Add(CreateItem("打开 " + BuildInfo.ProductName, HostReport.Open(null), FontStyle.Bold));
            Items.Add(CreateItem("写新邮件", HostReport.Compose));
            Items.Add(CreateItem("立即收信", HostReport.Synchronize));
            Items.Add(new ToolStripSeparator { AutoSize = false, Size = Scale(DesignWidth, SeparatorHeight), Margin = Padding.Empty });
            Items.Add(CreateItem("退出", HostReport.Exit));
            Items.Add(CreateSpacer(EdgePadding));
        }

        /// <summary>未读数与连接状态，显示在菜单顶部</summary>
        public string StatusText
        {
            set { header.StatusText = value; }
        }

        public override LayoutEngine LayoutEngine
        {
            get { return layout; }
        }

        /// <summary>多留 1 像素：最后一项的下边缘与窗口的恰好重合时，系统会认为放不下，从而显示滚动箭头</summary>
        public override Size GetPreferredSize(Size proposedSize)
        {
            return new Size(Scale(DesignWidth, 0).Width, Items.Cast<ToolStripItem>().Sum(item => item.Height) + 1);
        }

        /// <summary>系统只允许菜单自己移动其中的条目</summary>
        public void MoveItem(ToolStripItem item, Point location)
        {
            SetItemLocation(item, location);
        }

        protected override void OnHandleCreated(EventArgs eventArguments)
        {
            base.OnHandleCreated(eventArguments);
            WindowAppearance.RoundCorners(Handle);
        }

        protected override void OnOpening(CancelEventArgs eventArguments)
        {
            renderer.Palette = TrayMenuPalette.ReadCurrent();
            base.OnOpening(eventArguments);
        }

        private ToolStripItem CreateItem(string text, HostReport action, FontStyle fontStyle = FontStyle.Regular)
        {
            ToolStripMenuItem item = new ToolStripMenuItem(text)
            {
                AutoSize = false,
                Size = Scale(DesignWidth, ItemHeight),
                Margin = Padding.Empty,
                Padding = new Padding((int)(TextPadding * scale), 0, (int)(TextPadding * scale), 0),
                Font = new Font(Font, fontStyle),
            };
            item.Click += (sender, eventArguments) => report(action);
            return item;
        }

        /// <summary>首尾各留一点空，否则悬停的色牌会贴着边</summary>
        private ToolStripItem CreateSpacer(int height)
        {
            return new ToolStripLabel { AutoSize = false, Size = Scale(DesignWidth, height), Margin = Padding.Empty };
        }

        private Size Scale(int width, int height)
        {
            return Size.Ceiling(new SizeF(width * scale, height * scale));
        }
    }
}

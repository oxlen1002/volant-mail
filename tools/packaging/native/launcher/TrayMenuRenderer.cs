using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>托盘菜单各部分的画法，与界面里的菜单一致：悬停时是一块钴蓝的圆角色牌</summary>
    internal sealed class TrayMenuRenderer : ToolStripRenderer
    {
        private const float HighlightInset = 5;
        private const float HighlightRadius = 6;
        private const float SeparatorInset = 14;

        private readonly float scale;

        public TrayMenuRenderer(float scale)
        {
            this.scale = scale;
            Palette = TrayMenuPalette.ReadCurrent();
        }

        public TrayMenuPalette Palette { private get; set; }

        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs eventArguments)
        {
            eventArguments.Graphics.Clear(Palette.Surface);
        }

        /// <summary>圆角由系统裁切，边框也由系统画；较早的系统没有圆角，自己画一道直边</summary>
        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs eventArguments)
        {
            using (Pen pen = new Pen(Palette.Border))
            {
                Rectangle bounds = eventArguments.AffectedBounds;
                eventArguments.Graphics.DrawRectangle(pen, bounds.X, bounds.Y, bounds.Width - 1, bounds.Height - 1);
            }
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs eventArguments)
        {
            if (!eventArguments.Item.Selected)
            {
                return;
            }
            Size size = eventArguments.Item.Size;
            RectangleF plate = new RectangleF(HighlightInset * scale, scale, size.Width - 2 * HighlightInset * scale, size.Height - 2 * scale);
            Graphics graphics = eventArguments.Graphics;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath outline = CreateRoundedRectangle(plate, HighlightRadius * scale))
            using (SolidBrush brush = new SolidBrush(Livery.BodyColor))
            {
                graphics.FillPath(brush, outline);
            }
        }

        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs eventArguments)
        {
            Size size = eventArguments.Item.Size;
            Padding padding = eventArguments.Item.Padding;
            Rectangle area = new Rectangle(padding.Left, 0, size.Width - padding.Horizontal, size.Height);
            Color color = eventArguments.Item.Selected ? Color.White : Palette.Text;
            TextRenderer.DrawText(eventArguments.Graphics, eventArguments.Text, eventArguments.TextFont, area, color, TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);
        }

        protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs eventArguments)
        {
            Size size = eventArguments.Item.Size;
            using (Pen pen = new Pen(Palette.Separator))
            {
                int top = size.Height / 2;
                eventArguments.Graphics.DrawLine(pen, SeparatorInset * scale, top, size.Width - SeparatorInset * scale, top);
            }
        }

        private static GraphicsPath CreateRoundedRectangle(RectangleF area, float radius)
        {
            float diameter = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(area.Left, area.Top, diameter, diameter, 180, 90);
            path.AddArc(area.Right - diameter, area.Top, diameter, diameter, 270, 90);
            path.AddArc(area.Right - diameter, area.Bottom - diameter, diameter, diameter, 0, 90);
            path.AddArc(area.Left, area.Bottom - diameter, diameter, diameter, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}

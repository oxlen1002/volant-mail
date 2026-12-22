using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Linq;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>托盘菜单顶部的机身：字标、当前状态与一道航空斜纹。只供查看，不能选中</summary>
    internal sealed class TrayMenuHeader : ToolStripItem
    {
        private const int TitleHeight = 40;
        private const int StatusLineHeight = 18;
        private const int BottomPadding = 9;
        private const int StripeHeight = 5;
        private const int LeftPadding = 14;
        private const float WordmarkSize = 19;
        private const float StatusFontSize = 12;
        private const float FinWidth = 74;

        private readonly int designWidth;
        private readonly float scale;
        private string[] statusLines = new string[0];

        public TrayMenuHeader(int designWidth, float scale)
        {
            this.designWidth = designWidth;
            this.scale = scale;
            AutoSize = false;
            Margin = Padding.Empty;
            StatusText = "";
        }

        public override bool CanSelect
        {
            get { return false; }
        }

        /// <summary>每行一项，例如未读数与连接状态</summary>
        public string StatusText
        {
            set
            {
                statusLines = value.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
                AccessibleName = string.Join("，", new[] { BuildInfo.ProductName }.Concat(statusLines));
                Size = Size.Ceiling(new SizeF(designWidth * scale, DesignHeight * scale));
                Invalidate();
            }
        }

        private int DesignHeight
        {
            get { return TitleHeight + statusLines.Length * StatusLineHeight + BottomPadding + StripeHeight; }
        }

        protected override void OnPaint(PaintEventArgs eventArguments)
        {
            Graphics graphics = eventArguments.Graphics;
            graphics.ScaleTransform(scale, scale);
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            float bodyHeight = DesignHeight - StripeHeight;
            graphics.Clear(Livery.BodyColor);
            DrawFin(graphics, bodyHeight);
            DrawWordmark(graphics);
            DrawStatus(graphics);
            Livery.DrawStripe(graphics, new RectangleF(0, bodyHeight, designWidth, StripeHeight), StripeHeight + 3, 0);
        }

        private void DrawFin(Graphics graphics, float height)
        {
            float left = designWidth - FinWidth;
            Livery.FillSlantedBand(graphics, Livery.SignalColor, left, 5, height);
            Livery.FillSlantedBand(graphics, Livery.HighlightColor, left + 5, 2, height);
            Livery.FillSlantedBand(graphics, Livery.FinColor, left + 7, designWidth, height);
            Livery.DrawMark(graphics, new PointF(designWidth - 59, height / 2 - 20), 0.64f);
        }

        private static void DrawWordmark(Graphics graphics)
        {
            string[] words = BuildInfo.ProductName.Split(' ');
            float width = Livery.DrawLeadingWord(graphics, words[0], WordmarkSize, new PointF(LeftPadding, 13));
            Livery.DrawTrailingWord(graphics, words[1], WordmarkSize, new PointF(LeftPadding + width + WordmarkSize * 0.3f, 13));
        }

        private void DrawStatus(Graphics graphics)
        {
            using (Font font = new Font("Microsoft YaHei UI", StatusFontSize, FontStyle.Regular, GraphicsUnit.Pixel))
            using (SolidBrush brush = new SolidBrush(Color.FromArgb(222, Color.White)))
            {
                for (int index = 0; index < statusLines.Length; index += 1)
                {
                    graphics.DrawString(statusLines[index], font, brush, new PointF(LeftPadding, TitleHeight + index * StatusLineHeight), StringFormat.GenericTypographic);
                }
            }
        }
    }
}

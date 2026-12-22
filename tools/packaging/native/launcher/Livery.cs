using System.Drawing;
using System.Drawing.Drawing2D;

namespace VolantMail.Launcher
{
    /// <summary>与界面一致的“航线涂装”：颜色，以及标志、斜切色带与航空斜纹的画法。启动画面与托盘菜单共用</summary>
    internal static class Livery
    {
        public static readonly Color BodyColor = Color.FromArgb(0x15, 0x34, 0xD1);
        public static readonly Color FinColor = Color.FromArgb(0x0E, 0x24, 0x9C);
        public static readonly Color SignalColor = Color.FromArgb(0xFF, 0x4B, 0x2B);
        public static readonly Color HighlightColor = Color.FromArgb(0xFF, 0xC9, 0x33);

        /// <summary>一个周期依次是红、白、蓝、白四条</summary>
        public const int BarsPerStripePeriod = 4;

        /// <summary>斜切 14°：高度每增加 1，水平方向偏移这么多</summary>
        private const float SlantRatio = 0.2493f;
        private const float StripeSlantRatio = 0.625f;
        private const string DisplayFontName = "Bahnschrift";

        /// <summary>自上而下向左倾斜的色带，left 是它在顶边的位置</summary>
        public static void FillSlantedBand(Graphics graphics, Color color, float left, float width, float height)
        {
            float slant = height * SlantRatio;
            using (SolidBrush brush = new SolidBrush(color))
            {
                graphics.FillPolygon(brush, new[]
                {
                    new PointF(left, 0),
                    new PointF(left + width, 0),
                    new PointF(left + width - slant, height),
                    new PointF(left - slant, height),
                });
            }
        }

        /// <summary>红白蓝相间的航空斜纹，offset 是整体向右移动的距离</summary>
        public static void DrawStripe(Graphics graphics, RectangleF area, float barWidth, float offset)
        {
            float slant = area.Height * StripeSlantRatio;
            graphics.FillRectangle(Brushes.White, area);
            using (SolidBrush signalBrush = new SolidBrush(SignalColor))
            using (SolidBrush bodyBrush = new SolidBrush(BodyColor))
            {
                float period = barWidth * BarsPerStripePeriod;
                for (float left = area.Left + offset - period; left < area.Right + slant; left += period)
                {
                    FillStripeBar(graphics, signalBrush, left, barWidth, area, slant);
                    FillStripeBar(graphics, bodyBrush, left + barWidth * 2, barWidth, area, slant);
                }
            }
        }

        /// <summary>品牌标志去掉底色后的部分，几何与 apps/web/src/assets/volant-mail.svg 相同，原图边长为 64</summary>
        public static void DrawMark(Graphics graphics, PointF position, float scale)
        {
            GraphicsState state = graphics.Save();
            graphics.TranslateTransform(position.X, position.Y);
            graphics.ScaleTransform(scale, scale);
            using (GraphicsPath envelope = new GraphicsPath())
            using (SolidBrush signalBrush = new SolidBrush(SignalColor))
            using (SolidBrush highlightBrush = new SolidBrush(HighlightColor))
            {
                envelope.AddLine(8, 27, 8, 46);
                envelope.AddArc(8, 40, 12, 12, 180, -90);
                envelope.AddArc(42, 40, 12, 12, 90, -90);
                envelope.AddLines(new[] { new PointF(54, 26), new PointF(31, 47) });
                envelope.CloseFigure();
                graphics.FillPath(Brushes.White, envelope);
                graphics.FillPolygon(signalBrush, new[]
                {
                    new PointF(8, 15.5f), new PointF(23.4f, 15.5f), new PointF(31, 28), new PointF(45, 12.5f), new PointF(60, 12.5f), new PointF(31, 41.5f),
                });
                graphics.FillPolygon(highlightBrush, new[]
                {
                    new PointF(45, 12.5f), new PointF(60, 12.5f), new PointF(52.8f, 19.7f), new PointF(38.5f, 19.7f),
                });
            }
            graphics.Restore(state);
        }

        /// <summary>字标的前一个词：加粗并前倾，倾角与机身的斜切一致。返回它占用的宽度</summary>
        public static float DrawLeadingWord(Graphics graphics, string word, float size, PointF position)
        {
            GraphicsState state = graphics.Save();
            using (Font font = new Font(DisplayFontName, size, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Matrix slant = new Matrix(1, 0, -SlantRatio, 1, position.X + size * SlantRatio, position.Y))
            {
                graphics.MultiplyTransform(slant);
                graphics.DrawString(word, font, Brushes.White, PointF.Empty, StringFormat.GenericTypographic);
                graphics.Restore(state);
                return graphics.MeasureString(word, font, PointF.Empty, StringFormat.GenericTypographic).Width;
            }
        }

        /// <summary>字标的后一个词：笔画收细，两者读作一个整体</summary>
        public static void DrawTrailingWord(Graphics graphics, string word, float size, PointF position)
        {
            using (Font font = new Font(DisplayFontName, size, FontStyle.Regular, GraphicsUnit.Pixel))
            {
                graphics.DrawString(word, font, Brushes.White, position, StringFormat.GenericTypographic);
            }
        }

        private static void FillStripeBar(Graphics graphics, Brush brush, float left, float width, RectangleF area, float slant)
        {
            graphics.FillPolygon(brush, new[]
            {
                new PointF(left + slant, area.Top),
                new PointF(left + slant + width, area.Top),
                new PointF(left + width, area.Bottom),
                new PointF(left, area.Bottom),
            });
        }
    }
}

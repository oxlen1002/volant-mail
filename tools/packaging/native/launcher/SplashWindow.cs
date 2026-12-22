using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.ExceptionServices;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 解开程序文件时的等待画面，沿用界面的“航线涂装”：钴蓝机身、斜切的尾翼与流动的航空斜纹。
    /// 只在首次启动和更新后出现几秒，平时启动足够快，不需要它。
    /// </summary>
    internal sealed class SplashWindow : Form
    {
        private const int SceneWidth = 480;
        private const int SceneHeight = 272;
        private const int StripeHeight = 14;
        private const int StripeBar = 14;
        private const int StripePeriod = StripeBar * 4;
        private const int StripeCycleMs = 720;
        private const int FrameIntervalMs = 15;
        private const float DefaultDpi = 96f;
        private const string WaitingText = "正在准备程序文件，只需几秒";

        private static readonly Color BodyColor = Color.FromArgb(0x15, 0x34, 0xD1);
        private static readonly Color FinColor = Color.FromArgb(0x0E, 0x24, 0x9C);
        private static readonly Color SignalColor = Color.FromArgb(0xFF, 0x4B, 0x2B);
        private static readonly Color HighlightColor = Color.FromArgb(0xFF, 0xC9, 0x33);

        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly Timer frameTimer = new Timer { Interval = FrameIntervalMs };
        private readonly float scale;
        private bool isWorkDone;

        private SplashWindow()
        {
            using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero))
            {
                scale = screen.DpiX / DefaultDpi;
            }
            AutoScaleMode = AutoScaleMode.None;
            ClientSize = Size.Ceiling(new SizeF(SceneWidth * scale, SceneHeight * scale));
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            Text = BuildInfo.ProductName;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
            Rectangle stripeArea = Rectangle.FromLTRB(0, (int)((SceneHeight - StripeHeight) * scale) - 1, ClientSize.Width, ClientSize.Height);
            frameTimer.Tick += (sender, eventArguments) => Invalidate(stripeArea);
            frameTimer.Enabled = NativeMethods.AreAnimationsEnabled();
        }

        /// <summary>在后台执行工作并显示等待画面，完成后关闭；工作中的异常原样抛给调用者</summary>
        public static void ShowWhile(Action work)
        {
            Application.EnableVisualStyles();
            ExceptionDispatchInfo failure = null;
            using (SplashWindow window = new SplashWindow())
            {
                window.Shown += async (sender, eventArguments) =>
                {
                    try
                    {
                        await Task.Run(work);
                    }
                    catch (Exception exception)
                    {
                        failure = ExceptionDispatchInfo.Capture(exception);
                    }
                    window.isWorkDone = true;
                    window.Close();
                };
                Application.Run(window);
            }
            if (failure != null)
            {
                failure.Throw();
            }
        }

        protected override void OnHandleCreated(EventArgs eventArguments)
        {
            base.OnHandleCreated(eventArguments);
            WindowAppearance.RoundCorners(Handle);
        }

        /// <summary>解到一半时不响应 Alt+F4，避免留下不完整的文件</summary>
        protected override void OnFormClosing(FormClosingEventArgs eventArguments)
        {
            eventArguments.Cancel = eventArguments.CloseReason == CloseReason.UserClosing && !isWorkDone;
            base.OnFormClosing(eventArguments);
        }

        protected override void OnPaint(PaintEventArgs eventArguments)
        {
            DrawScene(eventArguments.Graphics, scale, frameTimer.Enabled ? clock.ElapsedMilliseconds : 0);
        }

        protected override void Dispose(bool isDisposing)
        {
            if (isDisposing)
            {
                frameTimer.Dispose();
            }
            base.Dispose(isDisposing);
        }

        private static void DrawScene(Graphics graphics, float scale, long elapsedMs)
        {
            graphics.ScaleTransform(scale, scale);
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.TextRenderingHint = TextRenderingHint.AntiAlias;
            graphics.Clear(BodyColor);
            DrawFin(graphics);
            DrawBrandMark(graphics, new PointF(344, 72), 1.75f);
            DrawTitles(graphics);
            DrawStripe(graphics, StripePeriod * (elapsedMs % StripeCycleMs) / (float)StripeCycleMs);
        }

        /// <summary>右侧的尾翼，边缘压一红一黄两道，倾角与界面侧栏一致（14°）</summary>
        private static void DrawFin(Graphics graphics)
        {
            FillSlantedBand(graphics, SignalColor, 316, 14);
            FillSlantedBand(graphics, HighlightColor, 330, 6);
            FillSlantedBand(graphics, FinColor, 336, SceneWidth);
        }

        private static void FillSlantedBand(Graphics graphics, Color color, float left, float width)
        {
            const float slant = SceneHeight * 0.2493f;
            using (SolidBrush brush = new SolidBrush(color))
            {
                graphics.FillPolygon(brush, new[]
                {
                    new PointF(left, 0),
                    new PointF(left + width, 0),
                    new PointF(left + width - slant, SceneHeight),
                    new PointF(left - slant, SceneHeight),
                });
            }
        }

        /// <summary>品牌标志，几何与 favicon.svg 相同</summary>
        private static void DrawBrandMark(Graphics graphics, PointF position, float size)
        {
            GraphicsState state = graphics.Save();
            graphics.TranslateTransform(position.X, position.Y);
            graphics.ScaleTransform(size, size);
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

        private static void DrawTitles(Graphics graphics)
        {
            using (Font titleFont = new Font("Microsoft YaHei UI", 58, FontStyle.Bold, GraphicsUnit.Pixel))
            using (Font latinFont = new Font("Bahnschrift", 15, FontStyle.Regular, GraphicsUnit.Pixel))
            using (Font waitingFont = new Font("Microsoft YaHei UI", 13, FontStyle.Regular, GraphicsUnit.Pixel))
            using (SolidBrush waitingBrush = new SolidBrush(Color.FromArgb(214, Color.White)))
            using (StringFormat format = new StringFormat(StringFormat.GenericTypographic))
            {
                graphics.DrawString(BuildInfo.ProductName, titleFont, Brushes.White, new PointF(31, 52), format);
                DrawSpaced(graphics, BuildInfo.LatinName.ToUpperInvariant(), latinFont, new PointF(36, 136), 3.2f, format);
                graphics.DrawString(WaitingText, waitingFont, waitingBrush, new PointF(36, 206), format);
            }
        }

        private static void DrawSpaced(Graphics graphics, string text, Font font, PointF position, float spacing, StringFormat format)
        {
            float left = position.X;
            foreach (char character in text)
            {
                string glyph = character.ToString();
                graphics.DrawString(glyph, font, Brushes.White, new PointF(left, position.Y), format);
                left += (character == ' ' ? font.Size * 0.28f : graphics.MeasureString(glyph, font, PointF.Empty, format).Width) + spacing;
            }
        }

        private static void DrawStripe(Graphics graphics, float offset)
        {
            const float top = SceneHeight - StripeHeight;
            const float slant = StripeHeight * 0.625f;
            graphics.FillRectangle(Brushes.White, 0, top, SceneWidth, StripeHeight);
            using (SolidBrush signalBrush = new SolidBrush(SignalColor))
            using (SolidBrush bodyBrush = new SolidBrush(BodyColor))
            {
                for (float left = offset - StripePeriod; left < SceneWidth + slant; left += StripePeriod)
                {
                    FillStripeBar(graphics, signalBrush, left, top, slant);
                    FillStripeBar(graphics, bodyBrush, left + StripeBar * 2, top, slant);
                }
            }
        }

        private static void FillStripeBar(Graphics graphics, Brush brush, float left, float top, float slant)
        {
            graphics.FillPolygon(brush, new[]
            {
                new PointF(left + slant, top),
                new PointF(left + slant + StripeBar, top),
                new PointF(left + StripeBar, SceneHeight),
                new PointF(left, SceneHeight),
            });
        }

        private static class NativeMethods
        {
            private const uint GetClientAreaAnimation = 0x1042;

            /// <summary>系统设置“动画效果”的开关，与界面遵守的是同一个</summary>
            public static bool AreAnimationsEnabled()
            {
                bool isEnabled;
                return !SystemParametersInfo(GetClientAreaAnimation, 0, out isEnabled, 0) || isEnabled;
            }

            [DllImport("user32.dll")]
            private static extern bool SystemParametersInfo(uint action, uint parameter, out bool value, uint options);
        }
    }
}

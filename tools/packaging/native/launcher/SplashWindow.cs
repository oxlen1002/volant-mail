using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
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
        private const int StripeCycleMs = 720;
        private const int FrameIntervalMs = 15;
        private const float WordmarkSize = 66;
        private const float DefaultDpi = 96f;
        private const string WaitingText = "正在准备程序文件，只需几秒";

        private readonly Stopwatch clock = Stopwatch.StartNew();
        private readonly Timer frameTimer = new Timer { Interval = FrameIntervalMs };
        private readonly float scale;
        private bool isFinished;

        public SplashWindow()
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
            Icon = BrandIcon.LoadLarge();
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
            Rectangle stripeArea = Rectangle.FromLTRB(0, (int)((SceneHeight - StripeHeight) * scale) - 1, ClientSize.Width, ClientSize.Height);
            frameTimer.Tick += (sender, eventArguments) => Invalidate(stripeArea);
            frameTimer.Enabled = NativeMethods.AreAnimationsEnabled();
        }

        public void Finish()
        {
            isFinished = true;
            Close();
        }

        protected override void OnHandleCreated(EventArgs eventArguments)
        {
            base.OnHandleCreated(eventArguments);
            WindowAppearance.RoundCorners(Handle);
            TaskbarIdentity.ApplyToWindow(Handle, Application.ExecutablePath);
        }

        /// <summary>解到一半时不响应 Alt+F4，避免留下不完整的文件</summary>
        protected override void OnFormClosing(FormClosingEventArgs eventArguments)
        {
            eventArguments.Cancel = eventArguments.CloseReason == CloseReason.UserClosing && !isFinished;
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
            const float stripePeriod = StripeBar * Livery.BarsPerStripePeriod;
            graphics.ScaleTransform(scale, scale);
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            graphics.TextRenderingHint = TextRenderingHint.AntiAlias;
            graphics.Clear(Livery.BodyColor);
            DrawFin(graphics);
            Livery.DrawMark(graphics, new PointF(344, 72), 1.75f);
            DrawTitles(graphics);
            Livery.DrawStripe(graphics, new RectangleF(0, SceneHeight - StripeHeight, SceneWidth, StripeHeight), StripeBar, stripePeriod * (elapsedMs % StripeCycleMs) / StripeCycleMs);
        }

        /// <summary>右侧的尾翼，边缘压一红一黄两道</summary>
        private static void DrawFin(Graphics graphics)
        {
            Livery.FillSlantedBand(graphics, Livery.SignalColor, 316, 14, SceneHeight);
            Livery.FillSlantedBand(graphics, Livery.HighlightColor, 330, 6, SceneHeight);
            Livery.FillSlantedBand(graphics, Livery.FinColor, 336, SceneWidth, SceneHeight);
        }

        private static void DrawTitles(Graphics graphics)
        {
            string[] words = BuildInfo.ProductName.Split(' ');
            Livery.DrawLeadingWord(graphics, words[0], WordmarkSize, new PointF(33, 42));
            Livery.DrawTrailingWord(graphics, words[1], WordmarkSize, new PointF(33, 42 + WordmarkSize * 1.02f));
            using (Font waitingFont = new Font("Microsoft YaHei UI", 13, FontStyle.Regular, GraphicsUnit.Pixel))
            using (SolidBrush waitingBrush = new SolidBrush(Color.FromArgb(214, Color.White)))
            {
                graphics.DrawString(WaitingText, waitingFont, waitingBrush, new PointF(36, 206), StringFormat.GenericTypographic);
            }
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

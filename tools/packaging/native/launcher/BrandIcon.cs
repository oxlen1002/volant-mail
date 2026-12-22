using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>从自己的 exe 里取出合适尺寸的图标。直接使用现成的像素，小图标才不会发糊。取出的图标会一直用到进程结束</summary>
    internal static class BrandIcon
    {
        /// <summary>图标文件里有的较大尺寸，见 tools/maintenance/assets/volant-mail.ico</summary>
        private static readonly int[] LargeFrameSizes = { 48, 64, 128, 256 };
        /// <summary>任务栏与切换窗口时用的比系统的“大图标”还大一些，给得充裕，缩小总比放大清晰</summary>
        private const float LargeSizeRatio = 1.5f;
        /// <summary>未读圆点的直径与镂空边，都是与图标边长的比例</summary>
        private const float BadgeRatio = 0.5f;
        private const float BadgeGapRatio = 0.08f;

        /// <summary>托盘与标题栏使用</summary>
        public static Icon LoadSmall()
        {
            return Load(SystemInformation.SmallIconSize.Width);
        }

        /// <summary>任务栏与切换窗口时使用</summary>
        public static Icon LoadLarge()
        {
            float neededSize = SystemInformation.IconSize.Width * LargeSizeRatio;
            return Load(LargeFrameSizes.First(size => size >= neededSize || size == LargeFrameSizes.Last()));
        }

        /// <summary>右下角带圆点的托盘图标，表示有未读邮件。位置与任务栏按钮的角标一致，标志里的 V 也不会被遮住</summary>
        public static Icon LoadSmallWithBadge()
        {
            using (Icon icon = LoadSmall())
            using (Bitmap bitmap = icon.ToBitmap())
            {
                using (Graphics graphics = Graphics.FromImage(bitmap))
                {
                    DrawBadge(graphics, bitmap.Width);
                }
                return Icon.FromHandle(bitmap.GetHicon());
            }
        }

        private static void DrawBadge(Graphics graphics, int iconSize)
        {
            float diameter = iconSize * BadgeRatio;
            float gap = Math.Max(1, iconSize * BadgeGapRatio);
            RectangleF badge = new RectangleF(iconSize - diameter, iconSize - diameter, diameter, diameter);
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (SolidBrush badgeBrush = new SolidBrush(Livery.SignalColor))
            {
                // 圆点周围挖空一圈，在任何颜色的任务栏上都与图标分得开
                graphics.CompositingMode = CompositingMode.SourceCopy;
                graphics.FillEllipse(Brushes.Transparent, RectangleF.Inflate(badge, gap, gap));
                graphics.CompositingMode = CompositingMode.SourceOver;
                graphics.FillEllipse(badgeBrush, badge);
            }
        }

        private static Icon Load(int size)
        {
            IntPtr handle;
            int identifier;
            PrivateExtractIcons(Application.ExecutablePath, 0, size, size, out handle, out identifier, 1, 0);
            return Icon.FromHandle(handle);
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern uint PrivateExtractIcons(string filePath, int index, int width, int height, out IntPtr icon, out int identifier, uint count, uint options);
    }
}

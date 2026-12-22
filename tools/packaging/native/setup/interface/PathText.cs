using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;

namespace VolantMail.Setup
{
    /// <summary>显示较长的路径：省略中间的部分，保留盘符与最后一级，两端才是用户关心的</summary>
    internal static class PathText
    {
        private const int MinimumLength = 16;

        public static void Show(TextBlock textBlock, string path, double availableWidth)
        {
            // 鼠标停留与读屏软件得到的都是完整的路径
            textBlock.ToolTip = path;
            AutomationProperties.SetName(textBlock, path);
            textBlock.Text = path;
            for (int length = path.Length - 1; Measure(textBlock) > availableWidth && length >= MinimumLength; length -= 1)
            {
                StringBuilder shortenedPath = new StringBuilder(length + 1);
                PathCompactPathEx(shortenedPath, path, (uint)shortenedPath.Capacity, 0);
                textBlock.Text = shortenedPath.ToString();
            }
        }

        private static double Measure(TextBlock textBlock)
        {
            textBlock.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            return textBlock.DesiredSize.Width;
        }

        [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)]
        private static extern bool PathCompactPathEx(StringBuilder output, string path, uint capacity, uint options);
    }
}

using System;
using System.Runtime.InteropServices;

namespace VolantMail
{
    /// <summary>由系统负责呈现的窗口外观。较早的系统不认识的属性会被忽略，保持默认样子</summary>
    internal static class WindowAppearance
    {
        private const int CloakAttribute = 13;
        private const int CornerPreferenceAttribute = 33;
        private const int RoundedCorner = 2;

        /// <summary>Windows 11 的圆角</summary>
        public static void RoundCorners(IntPtr window)
        {
            SetAttribute(window, CornerPreferenceAttribute, RoundedCorner);
        }

        /// <summary>窗口照常运行与绘制，但暂时不显示给用户，用来避开内容画好之前的空白</summary>
        public static void SetCloaked(IntPtr window, bool isCloaked)
        {
            SetAttribute(window, CloakAttribute, isCloaked ? 1 : 0);
        }

        private static void SetAttribute(IntPtr window, int attribute, int value)
        {
            DwmSetWindowAttribute(window, attribute, ref value, sizeof(int));
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int valueSize);
    }
}

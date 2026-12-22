using System.Drawing;
using Microsoft.Win32;

namespace VolantMail.Launcher
{
    /// <summary>托盘菜单的配色，跟随系统的“应用模式”</summary>
    internal sealed class TrayMenuPalette
    {
        private const string PersonalizationKey = @"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
        private const string LightModeValue = "AppsUseLightTheme";

        private static readonly TrayMenuPalette Light = new TrayMenuPalette(
            surface: Color.White,
            text: Color.FromArgb(0x16, 0x1D, 0x3A),
            separator: Color.FromArgb(0xE3, 0xE6, 0xF1),
            border: Color.FromArgb(0xD3, 0xD8, 0xE8));

        private static readonly TrayMenuPalette Dark = new TrayMenuPalette(
            surface: Color.FromArgb(0x14, 0x1A, 0x33),
            text: Color.FromArgb(0xEC, 0xEF, 0xFC),
            separator: Color.FromArgb(0x2B, 0x34, 0x5C),
            border: Color.FromArgb(0x2B, 0x34, 0x5C));

        public readonly Color Surface;
        public readonly Color Text;
        public readonly Color Separator;
        public readonly Color Border;

        private TrayMenuPalette(Color surface, Color text, Color separator, Color border)
        {
            Surface = surface;
            Text = text;
            Separator = separator;
            Border = border;
        }

        /// <summary>用户随时可能切换，因此每次打开菜单时重新读取。较早的系统没有这项设置，一律按浅色</summary>
        public static TrayMenuPalette ReadCurrent()
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(PersonalizationKey))
            {
                object lightMode = key == null ? null : key.GetValue(LightModeValue);
                return Equals(lightMode, 0) ? Dark : Light;
            }
        }
    }
}

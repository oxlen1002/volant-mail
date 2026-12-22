using System;
using System.IO;

namespace VolantMail.Setup
{
    /// <summary>命令行参数。双击运行时不带参数；批量部署与自检时不显示界面，全部由参数决定</summary>
    internal sealed class SetupOptions
    {
        private const string SilentArgument = "--silent";
        private const string NoDesktopShortcutArgument = "--no-desktop-shortcut";
        private const string RemoveDataArgument = "--remove-data";
        private const string DirectoryPrefix = "--directory=";
        private const string InstalledAtPrefix = "--installed-at=";

        public bool IsSilent { get; private set; }

        public bool IsDesktopShortcutSkipped { get; private set; }

        /// <summary>卸载时一并清空账户与邮件。显示界面时由用户自己勾选，这个参数不起作用</summary>
        public bool IsDataRemoved { get; private set; }

        /// <summary>安装位置，为空表示使用默认位置</summary>
        public string Directory { get; private set; }

        /// <summary>只在卸载程序的临时副本里出现，指明要卸载的是哪个目录</summary>
        public string InstalledAt { get; private set; }

        /// <summary>遇到无法识别的参数时抛出异常，此前已识别的仍然有效，例如错误该以哪种方式提示</summary>
        public void Apply(string[] arguments)
        {
            foreach (string argument in arguments)
            {
                Apply(argument);
            }
        }

        public static string FormatInstalledAt(string directory)
        {
            return InstalledAtPrefix + directory;
        }

        private void Apply(string argument)
        {
            if (argument == SilentArgument)
            {
                IsSilent = true;
            }
            else if (argument == NoDesktopShortcutArgument)
            {
                IsDesktopShortcutSkipped = true;
            }
            else if (argument == RemoveDataArgument)
            {
                IsDataRemoved = true;
            }
            else if (argument.StartsWith(DirectoryPrefix, StringComparison.Ordinal))
            {
                Directory = Path.GetFullPath(argument.Substring(DirectoryPrefix.Length));
            }
            else if (argument.StartsWith(InstalledAtPrefix, StringComparison.Ordinal))
            {
                InstalledAt = Path.GetFullPath(argument.Substring(InstalledAtPrefix.Length));
            }
            else
            {
                throw new ArgumentException("无法识别的参数：" + argument);
            }
        }
    }
}

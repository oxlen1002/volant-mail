using System;
using System.ComponentModel;
using System.Diagnostics;

namespace VolantMail.Setup
{
    /// <summary>安装、更新与修复的界面流程</summary>
    internal sealed class InstallFlow
    {
        private readonly Installer installer;
        private readonly SetupWindow window;
        private string directory;
        /// <summary>失败后返回重试时，保留用户之前的选择</summary>
        private bool hasDesktopShortcut;

        public InstallFlow(Installer installer, string directory)
        {
            this.installer = installer;
            this.directory = directory;
            hasDesktopShortcut = installer.IsDesktopShortcutWanted;
            window = SetupWindow.Create(BuildInfo.ProductName + "安装程序");
        }

        public void Run()
        {
            window.Run(CreateStartPage());
        }

        private SetupPage CreateStartPage()
        {
            return installer.Existing == null ? CreateInstallPage() : CreateUpdatePage(installer.Existing);
        }

        private SetupPage CreateInstallPage()
        {
            return new SetupPage
            {
                Title = "安装" + BuildInfo.ProductName,
                Description = string.Format("{0} · 占用约 {1} · 不需要管理员权限", BuildInfo.Version, Installer.FormatMegabytes(installer.RequiredBytes)),
                Location = directory,
                OnChangeLocation = ChangeLocation,
                OptionText = "在桌面放一个快捷方式",
                IsOptionChecked = hasDesktopShortcut,
                PrimaryText = "安装",
                OnPrimary = () => Install("正在安装"),
            };
        }

        private SetupPage CreateUpdatePage(InstallationRecord existing)
        {
            SetupPage page = new SetupPage
            {
                Location = directory,
                Notice = existing.Files.IsRunning ? InstallationFiles.RunningNotice : null,
            };
            int comparison = ParseVersion(existing.Version).CompareTo(ParseVersion(BuildInfo.Version));
            if (comparison < 0)
            {
                page.Title = "更新" + BuildInfo.ProductName;
                page.Description = existing.Version + " → " + BuildInfo.Version + "，账户与邮件保持不变。";
                page.PrimaryText = "更新";
                page.OnPrimary = () => Install("正在更新");
            }
            else if (comparison == 0)
            {
                page.Title = "重新安装";
                page.Description = "已经装好了 " + existing.Version + "。重新安装可以修复缺失的文件，账户与邮件保持不变。";
                page.PrimaryText = "重新安装";
                page.OnPrimary = () => Install("正在重新安装");
            }
            else
            {
                page.Title = "换回 " + BuildInfo.Version;
                page.Description = "这台电脑上是更新的 " + existing.Version + "。换回旧版本后，它保存的数据可能打不开。";
                page.PrimaryText = "仍要换回";
                page.OnPrimary = () => Install("正在换回旧版本");
            }
            return page;
        }

        private void ChangeLocation()
        {
            string selectedDirectory = window.PickFolder("选择安装位置");
            if (selectedDirectory != null)
            {
                directory = Installer.ResolveDirectory(selectedDirectory);
                window.ShowLocation(directory);
            }
        }

        private async void Install(string progressTitle)
        {
            if (installer.Existing == null)
            {
                hasDesktopShortcut = window.IsOptionChecked;
            }
            Exception failure = await window.RunJourneyAsync(progressTitle, FlightRoute.Arrival, progress => installer.Install(directory, hasDesktopShortcut, progress));
            window.ShowPage(failure == null ? CreateDonePage() : CreateFailurePage("没能装上", failure.Message));
        }

        private void Open()
        {
            try
            {
                Process.Start(new InstallationFiles(directory).Launcher).Dispose();
                window.Close();
            }
            catch (Win32Exception)
            {
                window.ShowPage(CreateFailurePage("没能打开", "程序可能刚被安全软件拦下了。请先放行，再重新安装。"));
            }
        }

        private SetupPage CreateDonePage()
        {
            bool isOnDesktop = hasDesktopShortcut && !installer.IsDesktopShortcutBlocked;
            return new SetupPage
            {
                Title = installer.Existing == null ? "安装好了" : "已经就绪",
                Description = isOnDesktop ? "桌面和开始菜单里都有" + BuildInfo.ProductName + "的图标。" : "以后可以从开始菜单打开" + BuildInfo.ProductName + "。",
                Notice = installer.IsDesktopShortcutBlocked ? Installer.DesktopShortcutBlockedNotice : null,
                PrimaryText = "打开" + BuildInfo.ProductName,
                OnPrimary = Open,
                SecondaryText = "完成",
                OnSecondary = window.Close,
            };
        }

        private SetupPage CreateFailurePage(string title, string description)
        {
            return new SetupPage
            {
                Title = title,
                Description = description,
                PrimaryText = "返回",
                OnPrimary = () => window.ShowPage(CreateStartPage()),
                SecondaryText = "关闭",
                OnSecondary = window.Close,
            };
        }

        /// <summary>忽略 -beta 之类的后缀。登记的内容可能被别的工具改坏，无法识别时按最旧的版本处理</summary>
        private static Version ParseVersion(string text)
        {
            Version version;
            return Version.TryParse(text.Split('-')[0], out version) ? version : new Version();
        }
    }
}

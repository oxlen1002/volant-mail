using System;

namespace VolantMail.Setup
{
    /// <summary>卸载的界面流程</summary>
    internal sealed class UninstallFlow
    {
        private readonly Uninstaller uninstaller;
        private readonly SetupWindow window;
        /// <summary>失败后返回重试时，保留用户之前的选择</summary>
        private bool isDataRemoved;

        public UninstallFlow(Uninstaller uninstaller)
        {
            this.uninstaller = uninstaller;
            window = SetupWindow.Create("卸载" + BuildInfo.ProductName);
        }

        public void Run()
        {
            window.Run(CreateStartPage());
        }

        private SetupPage CreateStartPage()
        {
            return new SetupPage
            {
                Title = "卸载" + BuildInfo.ProductName,
                Description = "会删除程序与快捷方式，邮箱服务器上的邮件不受影响。",
                Notice = uninstaller.IsRunning ? InstallationFiles.RunningNotice : null,
                OptionText = "同时删除这台电脑上的账户、邮件和草稿",
                IsOptionChecked = isDataRemoved,
                // 清空数据无法撤销，让按钮把后果说清楚
                OnOptionChange = isChecked => isChecked ? "卸载并删除数据" : "卸载",
                OnPrimary = Uninstall,
                SecondaryText = "取消",
                OnSecondary = window.Close,
            };
        }

        private async void Uninstall()
        {
            isDataRemoved = window.IsOptionChecked;
            Exception failure = await window.RunJourneyAsync("正在卸载", FlightRoute.Departure, progress => uninstaller.Uninstall(isDataRemoved, progress));
            window.ShowPage(failure == null ? CreateDonePage() : CreateFailurePage(failure));
        }

        private SetupPage CreateDonePage()
        {
            return new SetupPage
            {
                Title = "已经卸载",
                Description = uninstaller.HasRemovedData ? "这台电脑上的账户、邮件和草稿也已删除。" : "账户和邮件还留在这台电脑上，重新安装后可以接着用。",
                PrimaryText = "完成",
                OnPrimary = window.Close,
            };
        }

        private SetupPage CreateFailurePage(Exception failure)
        {
            return new SetupPage
            {
                Title = "没能卸载",
                Description = failure.Message,
                PrimaryText = "返回",
                OnPrimary = () => window.ShowPage(CreateStartPage()),
                SecondaryText = "关闭",
                OnSecondary = window.Close,
            };
        }
    }
}

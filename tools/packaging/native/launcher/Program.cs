using System;
using System.Linq;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 双击 Volant Mail 后运行的桌面程序：启动本地服务，代它显示窗口、托盘图标与系统通知，直到服务退出。
    /// 产品名等信息由打包脚本生成在 BuildInfo 里，不在这里重复填写。
    /// </summary>
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] arguments)
        {
            bool isHeadless = arguments.Contains(ServiceCommand.HeadlessArgument);
            Application.EnableVisualStyles();
            // 意外的错误统一在这里说明，不使用系统那个带“继续”按钮的对话框
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
            try
            {
                // 两个版本是同一份代码，内嵌了程序文件的就是免安装版
                DesktopSession.Run(EmbeddedPackages.Exist ? PortableEdition.CreatePlan(isHeadless) : InstalledEdition.CreatePlan(isHeadless));
                return 0;
            }
            catch (Exception exception)
            {
                if (isHeadless)
                {
                    StandardStreams.WriteError(exception.ToString());
                }
                else
                {
                    MessageBox.Show(exception.Message, BuildInfo.ProductName + " 遇到问题", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }
    }
}

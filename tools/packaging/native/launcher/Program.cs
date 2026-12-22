using System;
using System.Linq;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 双击“函达”后运行的启动器：启动本地服务，由服务打开窗口，随后自己退出。
    /// 产品名等信息由打包脚本生成在 BuildInfo 里，不在这里重复填写。
    /// </summary>
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] arguments)
        {
            bool isHeadless = arguments.Contains(LocalService.HeadlessArgument);
            try
            {
                // 两个版本是同一份代码，内嵌了程序文件的就是免安装版
                if (EmbeddedPackages.Exist)
                {
                    PortableEdition.Launch(isHeadless);
                }
                else
                {
                    InstalledEdition.Launch(isHeadless);
                }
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
                    MessageBox.Show(exception.Message, BuildInfo.ProductName + "没能启动", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }
    }
}

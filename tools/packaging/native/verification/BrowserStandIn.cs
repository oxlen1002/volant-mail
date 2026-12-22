using System;
using System.IO;
using System.Threading;

namespace VolantMail.Verification
{
    /// <summary>
    /// 自检时代替 Edge 的程序，不显示任何画面。启动后过一会儿才记下收到的参数：
    /// 记录里有它，就说明窗口确实打开了，而且没有随着启动它的程序一起被结束。
    /// </summary>
    internal static class BrowserStandIn
    {
        private const string WindowLogVariable = "VOLANT_WINDOW_LOG";
        private const int SurvivalMs = 1200;

        private static void Main(string[] arguments)
        {
            Thread.Sleep(SurvivalMs);
            File.AppendAllText(Environment.GetEnvironmentVariable(WindowLogVariable), string.Join(" ", arguments) + Environment.NewLine);
        }
    }
}

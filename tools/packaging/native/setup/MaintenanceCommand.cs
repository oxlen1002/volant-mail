using System;
using System.Diagnostics;
using System.Text;

namespace VolantMail.Setup
{
    /// <summary>更新与卸载时需要由程序自己完成的工作，对应 apps/server/src/main.ts 里的维护命令</summary>
    internal static class MaintenanceCommand
    {
        public const string QuitDescription = "正在等 " + BuildInfo.ProductName + " 把手头的邮件发完";

        /// <summary>服务退出前会先把排队的邮件发完，因此留出足够的时间</summary>
        private const int TimeoutMs = 60000;

        /// <summary>请正在运行的程序退出，窗口与托盘图标随之消失；没有运行时立即返回</summary>
        public static void Quit(ServiceCommand command)
        {
            Run(command, "--quit");
        }

        /// <summary>清空账户、邮件、草稿与系统凭据里的主密钥。程序正在运行时会先请它退出</summary>
        public static void RemoveData(ServiceCommand command)
        {
            Run(command, "--remove-data");
        }

        private static void Run(ServiceCommand command, string argument)
        {
            command.EnsureAvailable();
            StringBuilder errorOutput = new StringBuilder();
            using (Process process = new Process { StartInfo = command.CreateStartInfo(argument) })
            {
                process.ErrorDataReceived += (sender, line) => errorOutput.AppendLine(line.Data);
                process.Start();
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                if (!process.WaitForExit(TimeoutMs))
                {
                    process.Kill();
                    throw new TimeoutException(BuildInfo.ProductName + " 没有及时退出，请先从任务栏右侧的图标退出，再重试。");
                }
                // 等错误信息全部读完
                process.WaitForExit();
                if (process.ExitCode != 0)
                {
                    throw new InvalidOperationException(errorOutput.ToString().Trim());
                }
            }
        }
    }
}

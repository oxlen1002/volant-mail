using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;

namespace VolantMail.Launcher
{
    /// <summary>在后台启动本地服务，并等到它就绪或失败</summary>
    internal static class LocalService
    {
        /// <summary>与服务的命令行参数一致：只启动服务，不打开窗口</summary>
        public const string HeadlessArgument = "--no-window";

        /// <summary>已有实例正在退出时要等它把排队的邮件发完，因此比服务自身的等待时间再宽裕一些</summary>
        private const int StartupTimeoutMs = 60000;
        private const int MaxErrorLength = 600;

        /// <summary>
        /// 服务就绪后会输出一行文字；已有实例在运行时，它为那个实例打开新窗口后直接退出。
        /// 两种情况都算启动成功，之后启动器即可退出，不必常驻。
        /// </summary>
        public static void Start(ServiceCommand command, bool isHeadless)
        {
            command.EnsureAvailable();
            StringBuilder errorOutput = new StringBuilder();
            // 启动器继续往下执行之后，剩余的输出仍可能在后台线程里到达，因此用可以重复设置、不需要释放的对象
            TaskCompletionSource<bool> settled = new TaskCompletionSource<bool>();
            using (Process service = new Process())
            {
                service.StartInfo = command.CreateStartInfo(isHeadless ? HeadlessArgument : "");
                service.EnableRaisingEvents = true;
                service.Exited += (sender, eventArguments) => settled.TrySetResult(true);
                service.ErrorDataReceived += (sender, line) => errorOutput.AppendLine(line.Data);
                service.OutputDataReceived += (sender, line) =>
                {
                    if (!string.IsNullOrEmpty(line.Data))
                    {
                        StandardStreams.WriteOutput(line.Data);
                        settled.TrySetResult(true);
                    }
                };
                StartHolding(service, command.MainScript);
                service.BeginOutputReadLine();
                service.BeginErrorReadLine();

                if (!settled.Task.Wait(StartupTimeoutMs))
                {
                    throw new TimeoutException("后台服务没有在一分钟内就绪，请稍后再试");
                }
                if (service.HasExited && service.ExitCode != 0)
                {
                    // 等错误信息全部读完再提示
                    service.WaitForExit();
                    throw new InvalidOperationException(DescribeFailure(service.ExitCode, errorOutput.ToString().Trim()));
                }
            }
        }

        /// <summary>服务启动失败时会给出一句说明；崩溃时则可能是大段的技术信息，只截取开头</summary>
        private static string DescribeFailure(int exitCode, string errorText)
        {
            if (errorText.Length == 0)
            {
                return "后台服务意外退出（" + exitCode + "）";
            }
            return errorText.Length > MaxErrorLength ? errorText.Substring(0, MaxErrorLength) + "…" : errorText;
        }

        /// <summary>
        /// 让服务进程继承一个打开的文件，直到退出才会释放。页面文件平时并不被占用，
        /// 有了它，新版本清理旧目录时才知道旧版本仍在运行。
        /// </summary>
        private static void StartHolding(Process service, string filePath)
        {
            using (new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Inheritable))
            {
                service.Start();
            }
        }
    }
}

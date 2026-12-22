using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;

namespace VolantMail.Launcher
{
    /// <summary>本地服务进程，以及与它的通信：标准输入输出上每行一条 JSON</summary>
    internal sealed class LocalService : IDisposable
    {
        /// <summary>告诉服务：窗口、托盘与系统通知由本程序代劳，见 apps/server/src/config/app-config.ts</summary>
        private const string HostVariable = "VOLANT_DESKTOP_HOST";
        /// <summary>已有实例正在退出时要等它把排队的邮件发完，因此比服务自身的等待时间再宽裕一些</summary>
        private const int StartupTimeoutMs = 60000;
        private const int MaxErrorLength = 600;

        private readonly Process process;
        private readonly StringBuilder errorOutput = new StringBuilder();
        private readonly StreamWriter reportWriter;

        private LocalService(ProcessStartInfo startInfo, string heldFilePath)
        {
            process = new Process { StartInfo = startInfo };
            process.ErrorDataReceived += (sender, line) => errorOutput.AppendLine(line.Data);
            StartHolding(heldFilePath);
            process.BeginErrorReadLine();
            // 不用系统代码页，否则中文系统上会写成 GBK
            reportWriter = new StreamWriter(process.StandardInput.BaseStream, new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
        }

        /// <summary>服务就绪时的自我介绍：入口地址，以及是由它自己还是由已在运行的实例提供服务</summary>
        public HostInstruction Greeting { get; private set; }

        /// <summary>启动服务并等到它就绪；失败时抛出的说明会直接显示给用户</summary>
        public static LocalService Start(ServiceCommand command, bool isHeadless)
        {
            command.EnsureAvailable();
            // 服务与浏览器会沿用当前目录并一直占用它，留在程序所在的目录会妨碍移动与卸载
            Environment.CurrentDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            ProcessStartInfo startInfo = command.CreateStartInfo(isHeadless ? ServiceCommand.HeadlessArgument : "");
            startInfo.RedirectStandardInput = true;
            startInfo.EnvironmentVariables[HostVariable] = "1";
            LocalService service = new LocalService(startInfo, command.MainScript);
            try
            {
                service.Greeting = service.WaitForGreeting();
                StandardStreams.WriteOutput(BuildInfo.ProductName + " 已启动：" + service.Greeting.LaunchUrl);
                return service;
            }
            catch
            {
                service.Dispose();
                throw;
            }
        }

        /// <summary>开始接收指令，直到服务退出。必须在界面线程上调用，两个回调也都在界面线程上执行</summary>
        public async void Listen(Action<HostInstruction> onInstruction, Action<int> onExited)
        {
            for (HostInstruction instruction = await ReadAsync(); instruction != null; instruction = await ReadAsync())
            {
                onInstruction(instruction);
            }
            onExited(await Task.Run(() => WaitForExitCode()));
        }

        public void Report(HostReport report)
        {
            try
            {
                reportWriter.WriteLine(report.ToJson());
            }
            catch (IOException)
            {
                // 服务刚刚退出，随后会收到通知
            }
        }

        public void Dispose()
        {
            process.Dispose();
        }

        private HostInstruction WaitForGreeting()
        {
            Task<HostInstruction> reading = ReadAsync();
            if (!reading.Wait(StartupTimeoutMs))
            {
                throw new TimeoutException("后台服务没有在一分钟内就绪，请稍后再试");
            }
            if (reading.Result == null)
            {
                throw new InvalidOperationException(DescribeFailure(WaitForExitCode(), errorOutput.ToString().Trim()));
            }
            return reading.Result;
        }

        /// <summary>读到下一条指令；服务退出、输出关闭后返回 null</summary>
        private async Task<HostInstruction> ReadAsync()
        {
            for (;;)
            {
                string line = await process.StandardOutput.ReadLineAsync().ConfigureAwait(false);
                HostInstruction instruction = line == null ? null : HostInstruction.Parse(line);
                if (line == null || instruction != null)
                {
                    return instruction;
                }
            }
        }

        /// <summary>等到错误信息全部读完才返回</summary>
        private int WaitForExitCode()
        {
            process.WaitForExit();
            return process.ExitCode;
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
        private void StartHolding(string filePath)
        {
            using (new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Inheritable))
            {
                process.Start();
            }
        }
    }
}

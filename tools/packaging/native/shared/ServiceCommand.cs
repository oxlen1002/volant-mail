using System;
using System.Diagnostics;
using System.IO;
using System.Text;

namespace VolantMail
{
    /// <summary>用自带的 Node.js 运行后端程序。启动服务与执行维护命令共用这一种方式</summary>
    internal sealed class ServiceCommand
    {
        /// <summary>只在后台启动，不打开窗口。启动器原样转交给服务，因此两边必须一致，见 apps/server/src/config/app-config.ts</summary>
        public const string HeadlessArgument = "--no-window";

        private const string WebDirectoryVariable = "VOLANT_WEB_DIST_DIR";

        public readonly string MainScript;

        private readonly string runtimePath;
        private readonly string webDirectory;

        public ServiceCommand(string runtimeDirectory, string applicationDirectory)
        {
            runtimePath = Path.Combine(runtimeDirectory, "node.exe");
            MainScript = Path.Combine(applicationDirectory, "server", "main.js");
            webDirectory = Path.Combine(applicationDirectory, "web");
        }

        public void EnsureAvailable()
        {
            if (!File.Exists(runtimePath) || !File.Exists(MainScript))
            {
                throw new FileNotFoundException("程序文件不完整，可能被安全软件拦下了。请先放行，再重新运行安装包或免安装版。");
            }
        }

        public ProcessStartInfo CreateStartInfo(string commandArguments)
        {
            ProcessStartInfo startInfo = new ProcessStartInfo
            {
                FileName = runtimePath,
                Arguments = "--disable-warning=ExperimentalWarning \"" + MainScript + "\" " + commandArguments,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            startInfo.EnvironmentVariables[WebDirectoryVariable] = webDirectory;
            return startInfo;
        }
    }
}

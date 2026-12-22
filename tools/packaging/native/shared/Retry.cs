using System;
using System.IO;
using System.Threading;

namespace VolantMail
{
    /// <summary>文件被短暂占用时重试：杀毒软件正在扫描，或刚退出的进程还没有释放</summary>
    internal static class Retry
    {
        private const int Attempts = 40;
        private const int DelayMs = 150;
        private const string OccupiedMessage = "有文件正被占用，请稍等片刻再试。" + BuildInfo.ProductName + " 若还在运行，请先从任务栏右侧的图标退出。";

        /// <summary>一直等不到时抛出 IOException，其中的说明会直接显示给用户</summary>
        public static void WhileOccupied(Action action)
        {
            for (int attempt = 1; ; attempt += 1)
            {
                try
                {
                    action();
                    return;
                }
                catch (Exception exception)
                {
                    if (!IsOccupied(exception))
                    {
                        throw;
                    }
                    if (attempt == Attempts)
                    {
                        throw new IOException(OccupiedMessage, exception);
                    }
                    Thread.Sleep(DelayMs);
                }
            }
        }

        /// <summary>视操作而定，系统会把“正在使用”报告为 IOException 或“拒绝访问”。“找不到”也属于前者，但等下去没有意义</summary>
        private static bool IsOccupied(Exception exception)
        {
            bool isMissing = exception is FileNotFoundException || exception is DirectoryNotFoundException;
            return !isMissing && (exception is IOException || exception is UnauthorizedAccessException);
        }
    }
}

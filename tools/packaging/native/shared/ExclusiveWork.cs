using System;
using System.Threading;

namespace VolantMail
{
    /// <summary>同一时刻只允许一个进程执行的工作，例如解开程序文件、安装与卸载</summary>
    internal static class ExclusiveWork
    {
        /// <summary>等不到时抛出 occupiedMessage，这句话会直接显示给用户</summary>
        public static void Run(string name, int timeoutMs, string occupiedMessage, Action action)
        {
            using (Mutex mutex = new Mutex(false, @"Local\" + name))
            {
                if (!WaitForTurn(mutex, timeoutMs))
                {
                    throw new TimeoutException(occupiedMessage);
                }
                try
                {
                    action();
                }
                finally
                {
                    mutex.ReleaseMutex();
                }
            }
        }

        private static bool WaitForTurn(Mutex mutex, int timeoutMs)
        {
            try
            {
                return mutex.WaitOne(timeoutMs);
            }
            catch (AbandonedMutexException)
            {
                // 上一个进程中途退出，锁已经转交过来
                return true;
            }
        }
    }
}

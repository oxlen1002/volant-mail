using System;

namespace VolantMail.Launcher
{
    /// <summary>怎样启动服务。安装版与免安装版的差别只在这里</summary>
    internal sealed class LaunchPlan
    {
        /// <summary>放好程序文件并启动服务，就绪后返回</summary>
        public readonly Func<LocalService> Start;
        /// <summary>需要先解开程序文件，得花上几秒，期间应当显示等待画面</summary>
        public readonly bool IsLengthy;

        public LaunchPlan(Func<LocalService> start, bool isLengthy)
        {
            Start = start;
            IsLengthy = isLengthy;
        }
    }
}

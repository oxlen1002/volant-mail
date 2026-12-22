using System;
using System.Runtime.ExceptionServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace VolantMail.Launcher
{
    /// <summary>从启动服务到它退出的全过程，也是本程序的消息循环</summary>
    internal sealed class DesktopSession : ApplicationContext
    {
        /// <summary>服务就绪后窗口很快就会出现。没有可用的浏览器内核时，服务会直接改用默认浏览器，不再有消息，因此最多等这么久</summary>
        private const int SplashLingerMs = 4000;

        private LocalService service;
        private DesktopHost host;
        private ExceptionDispatchInfo failure;

        /// <summary>一直运行到服务退出；启动失败的原因原样抛给调用者</summary>
        public static void Run(LaunchPlan plan)
        {
            // 之后收到的指令都要回到界面线程上执行
            SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
            using (DesktopSession session = new DesktopSession())
            {
                if (plan.IsLengthy)
                {
                    session.StartBehindSplash(plan);
                }
                else
                {
                    // 平时不到一秒。消息循环开始之前鼠标指针会一直显示为忙碌，用户知道双击已经生效
                    session.Attach(plan.Start());
                }
                Application.Run(session);
                if (session.failure != null)
                {
                    session.failure.Throw();
                }
            }
        }

        protected override void Dispose(bool isDisposing)
        {
            if (isDisposing && service != null)
            {
                host.Dispose();
                service.Dispose();
            }
            base.Dispose(isDisposing);
        }

        /// <summary>等待画面一直留到应用窗口出现，中间不会空出一段，新窗口也能接着显示在最前面</summary>
        private async void StartBehindSplash(LaunchPlan plan)
        {
            using (SplashWindow splash = new SplashWindow())
            {
                splash.Show();
                try
                {
                    Task windowSettled = Attach(await Task.Run(plan.Start));
                    await Task.WhenAny(windowSettled, Task.Delay(SplashLingerMs));
                }
                catch (Exception exception)
                {
                    failure = ExceptionDispatchInfo.Capture(exception);
                    ExitThread();
                }
                splash.Finish();
            }
        }

        /// <summary>开始听从服务的指令。返回的任务在应用窗口出现、或确定打不开时完成</summary>
        private Task Attach(LocalService startedService)
        {
            TaskCompletionSource<bool> windowSettled = new TaskCompletionSource<bool>();
            service = startedService;
            host = new DesktopHost(startedService);
            host.WindowSettled += () => windowSettled.TrySetResult(true);
            host.Finished += ExitThread;
            host.Listen();
            return windowSettled.Task;
        }
    }
}

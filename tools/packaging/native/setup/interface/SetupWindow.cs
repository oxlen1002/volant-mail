using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Shell;

namespace VolantMail.Setup
{
    /// <summary>安装与卸载共用的窗口：显示一页内容，或显示进行中的航线。流程由 InstallFlow 与 UninstallFlow 决定</summary>
    internal sealed class SetupWindow
    {
        /// <summary>WPF 没有字间距，逐字之间插入极窄的空格</summary>
        private const string LetterSpacing = "\u200A\u200A";
        private const int EntranceDelayMs = 160;
        /// <summary>内容自上而下依次出现的间隔</summary>
        private const int EntranceStaggerMs = 55;
        private const double EntranceOffset = 18;
        /// <summary>实际工作往往一两秒就完成，至少让标志从容地飞完全程</summary>
        private const int MinimumFlightMs = 900;
        private const int FlightStageMs = 1100;
        private const int ArrivalMs = 420;
        /// <summary>最后一小段留到真正完成时再飞</summary>
        private const double WorkingFractionLimit = 0.94;

        private readonly Window window;
        private readonly FlightScene scene;
        private readonly Panel pagePanel;
        private readonly Border locationPanel;
        private readonly Button primaryButton;
        private readonly Button secondaryButton;
        private readonly CheckBox optionCheckBox;
        private readonly TextBlock progressText;
        private readonly TaskbarItemInfo taskbar;
        private SetupPage page;
        private SetupProgress latestProgress;
        private bool isBusy;
        private bool isInFlight;

        private SetupWindow(Window window)
        {
            this.window = window;
            pagePanel = Find<Panel>("Page");
            locationPanel = Find<Border>("LocationPanel");
            primaryButton = Find<Button>("PrimaryButton");
            secondaryButton = Find<Button>("SecondaryButton");
            optionCheckBox = Find<CheckBox>("OptionCheckBox");
            progressText = Find<TextBlock>("ProgressText");
            taskbar = Find<TaskbarItemInfo>("Taskbar");
            scene = new FlightScene(window);

            TextBlock latinName = Find<TextBlock>("LatinName");
            latinName.Text = string.Join(LetterSpacing, BuildInfo.LatinName.ToUpperInvariant().Select(letter => letter.ToString()));
            AutomationProperties.SetName(latinName, BuildInfo.LatinName);
            primaryButton.Click += (sender, eventArguments) => page.OnPrimary();
            secondaryButton.Click += (sender, eventArguments) => page.OnSecondary();
            Find<Button>("ChangeLocationButton").Click += (sender, eventArguments) => page.OnChangeLocation();
            Find<Button>("MinimizeButton").Click += (sender, eventArguments) => window.WindowState = WindowState.Minimized;
            Find<Button>("CloseButton").Click += (sender, eventArguments) => window.Close();
            optionCheckBox.Checked += (sender, eventArguments) => ApplyOption();
            optionCheckBox.Unchecked += (sender, eventArguments) => ApplyOption();
            // 进行到一半时关闭会留下不完整的程序
            window.Closing += (sender, eventArguments) => eventArguments.Cancel = isBusy;
        }

        public bool IsOptionChecked
        {
            get { return optionCheckBox.IsChecked == true; }
        }

        private IntPtr Handle
        {
            get { return new WindowInteropHelper(window).Handle; }
        }

        public static SetupWindow Create(string title)
        {
            using (Stream layout = EmbeddedResource.Open(BuildInfo.SetupLayoutResource))
            {
                Window window = (Window)XamlReader.Load(layout);
                window.Title = title;
                return new SetupWindow(window);
            }
        }

        /// <summary>显示窗口并一直运行到它关闭</summary>
        public void Run(SetupPage firstPage)
        {
            window.SourceInitialized += (sender, eventArguments) =>
            {
                WindowAppearance.RoundCorners(Handle);
                WindowAppearance.SetCloaked(Handle, true);
            };
            // 第一帧画好之后才显示窗口并开始入场，既不会闪过一块白色，动画的开头也不会耗在准备过程里
            window.ContentRendered += (sender, eventArguments) =>
            {
                WindowAppearance.SetCloaked(Handle, false);
                scene.Enter();
                ShowPage(firstPage);
            };
            new Application().Run(window);
        }

        public void Close()
        {
            window.Close();
        }

        /// <summary>用户取消时返回 null</summary>
        public string PickFolder(string title)
        {
            return FolderPicker.Pick(Handle, title);
        }

        public void ShowLocation(string location)
        {
            Thickness padding = locationPanel.Padding;
            PathText.Show(Find<TextBlock>("LocationText"), location, pagePanel.Width - padding.Left - padding.Right);
        }

        public void ShowPage(SetupPage nextPage)
        {
            page = nextPage;
            isBusy = false;
            ShowText("TitleText", page.Title);
            ShowText("DescriptionText", page.Description);
            ShowText("NoticeText", page.Notice);
            ShowLocation(page.Location ?? "");
            locationPanel.Visibility = ToVisibility(page.Location != null);
            Find<UIElement>("ChangeLocationButton").Visibility = ToVisibility(page.OnChangeLocation != null);
            optionCheckBox.Content = page.OptionText;
            optionCheckBox.IsChecked = page.IsOptionChecked;
            optionCheckBox.Visibility = ToVisibility(page.OptionText != null);
            primaryButton.Content = page.PrimaryText;
            secondaryButton.Content = page.SecondaryText;
            secondaryButton.Visibility = ToVisibility(page.SecondaryText != null);
            ApplyOption();

            pagePanel.IsEnabled = true;
            pagePanel.Visibility = Visibility.Visible;
            RevealContent();
        }

        /// <summary>起飞，沿航线执行工作，结束后落地。返回工作失败的原因，成功时为 null</summary>
        public async Task<Exception> RunJourneyAsync(string title, FlightRoute route, Action<IProgress<SetupProgress>> work)
        {
            isBusy = true;
            isInFlight = false;
            latestProgress = null;
            pagePanel.IsEnabled = false;
            Find<TextBlock>("JourneyTitle").Text = title;
            progressText.Text = "";
            taskbar.ProgressValue = 0;
            taskbar.ProgressState = TaskbarItemProgressState.Normal;

            IProgress<SetupProgress> progress = new Progress<SetupProgress>(ReportProgress);
            Task takingOff = scene.TakeOffAsync(route);
            Task<Exception> working = Task.Run(() => Attempt(() => work(progress)));
            await takingOff;
            pagePanel.Visibility = Visibility.Hidden;
            isInFlight = true;
            ShowLatestProgress();
            await Task.WhenAll(working, Motion.Wait(MinimumFlightMs));
            Exception failure = working.Result;
            if (failure == null)
            {
                taskbar.ProgressValue = 1;
                await scene.FlyToAsync(1, ArrivalMs);
            }

            taskbar.ProgressState = TaskbarItemProgressState.None;
            // 卸载成功后标志已经飞走，其余情况都回到尾翼上
            await scene.LandAsync(failure != null || route != FlightRoute.Departure);
            return failure;
        }

        private static Exception Attempt(Action work)
        {
            try
            {
                work();
                return null;
            }
            catch (Exception exception)
            {
                return exception;
            }
        }

        private void ReportProgress(SetupProgress progress)
        {
            latestProgress = progress;
            ShowLatestProgress();
        }

        /// <summary>工作与起飞同时开始。起飞途中收到的进度先记下，标志到达航线起点之后再出发</summary>
        private void ShowLatestProgress()
        {
            if (!isInFlight || latestProgress == null)
            {
                return;
            }
            progressText.Text = latestProgress.Description;
            taskbar.ProgressValue = latestProgress.Fraction;
            scene.FlyToAsync(Math.Min(latestProgress.Fraction, WorkingFractionLimit), FlightStageMs);
        }

        private void ApplyOption()
        {
            if (page.OnOptionChange != null)
            {
                primaryButton.Content = page.OnOptionChange(IsOptionChecked);
            }
        }

        private void RevealContent()
        {
            int delayMs = EntranceDelayMs;
            foreach (UIElement element in pagePanel.Children.Cast<UIElement>().Where(element => element.Visibility == Visibility.Visible))
            {
                TranslateTransform offset = new TranslateTransform();
                element.RenderTransform = offset;
                Motion.AnimateFrom(element, UIElement.OpacityProperty, 0, 1, 300, Motion.EaseOut, delayMs);
                Motion.AnimateFrom(offset, TranslateTransform.YProperty, EntranceOffset, 0, 460, Motion.EaseOut, delayMs);
                delayMs += EntranceStaggerMs;
            }
        }

        private void ShowText(string name, string text)
        {
            TextBlock textBlock = Find<TextBlock>(name);
            textBlock.Text = text ?? "";
            textBlock.Visibility = ToVisibility(!string.IsNullOrEmpty(text));
        }

        private static Visibility ToVisibility(bool isVisible)
        {
            return isVisible ? Visibility.Visible : Visibility.Collapsed;
        }

        private T Find<T>(string name)
        {
            return (T)window.FindName(name);
        }
    }
}

using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media.Animation;

namespace VolantMail.Setup
{
    /// <summary>动画的统一出口。用户在系统里关闭了“动画效果”时，一律直接到达结果</summary>
    internal static class Motion
    {
        public static readonly IEasingFunction EaseOut = new CubicEase { EasingMode = EasingMode.EaseOut };
        public static readonly IEasingFunction EaseInOut = new CubicEase { EasingMode = EasingMode.EaseInOut };
        /// <summary>略微越过终点再回来，用于落定</summary>
        public static readonly IEasingFunction Settle = new BackEase { EasingMode = EasingMode.EaseOut, Amplitude = 0.35 };

        public static bool IsEnabled
        {
            get { return SystemParameters.ClientAreaAnimation; }
        }

        /// <summary>从当前值平滑过渡到目标值，正在进行的动画会被接替</summary>
        public static void Animate(IAnimatable target, DependencyProperty property, double value, int durationMs, IEasingFunction easing, int delayMs = 0)
        {
            target.BeginAnimation(property, new DoubleAnimation
            {
                To = value,
                BeginTime = ToDuration(delayMs),
                Duration = ToDuration(durationMs),
                EasingFunction = easing,
            });
        }

        /// <summary>先跳到起始值，再过渡到目标值。延迟期间一直停在起始值，不会先闪现一下</summary>
        public static void AnimateFrom(IAnimatable target, DependencyProperty property, double initialValue, double value, int durationMs, IEasingFunction easing, int delayMs = 0)
        {
            target.BeginAnimation(property, null);
            ((DependencyObject)target).SetValue(property, initialValue);
            Animate(target, property, value, durationMs, easing, delayMs);
        }

        public static Task Wait(int durationMs)
        {
            return IsEnabled ? Task.Delay(durationMs) : Task.FromResult(true);
        }

        private static TimeSpan ToDuration(int milliseconds)
        {
            return IsEnabled ? TimeSpan.FromMilliseconds(milliseconds) : TimeSpan.Zero;
        }
    }
}

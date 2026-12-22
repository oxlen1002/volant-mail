using System;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;

namespace VolantMail.Setup
{
    /// <summary>
    /// 窗口里的动画：尾翼像幕布一样横扫换页，信封标志从尾翼起飞、沿航线前进、最后落回尾翼。
    /// 标志的位置由两个量决定：离开尾翼的程度，以及在航线上的进度，任何时刻都可以被新的动画平滑接替。
    /// </summary>
    internal sealed class FlightScene : UIElement
    {
        private const double CurtainHidden = 320;
        private const double CurtainCovering = -575;
        private const double RestingScale = 2.5;
        private const double FlyingScale = 0.92;
        private const double StripeBarWidth = 14;
        private const double StripeSlant = 8.75;
        /// <summary>红、白、蓝、白各一格为一个周期</summary>
        private const double StripePeriod = StripeBarWidth * 4;
        private const int StripeCycleMs = 900;
        private const double MarkerRadius = 6;
        /// <summary>标志停在终点时不会盖住地名</summary>
        private const double MarkerNameGap = 25;
        private static readonly Point RestingPosition = new Point(607, 188);

        private static readonly DependencyProperty TakeoffProperty = RegisterPosition("Takeoff");
        private static readonly DependencyProperty FlownFractionProperty = RegisterPosition("FlownFraction");

        private readonly Window window;
        private readonly TranslateTransform curtain;
        private readonly TranslateTransform stripeOffset;
        private readonly ScaleTransform markScale;
        private readonly RotateTransform markRotation;
        private readonly TranslateTransform markPosition;
        private readonly FrameworkElement mark;
        private readonly FrameworkElement journey;
        private readonly Path flownRoute;
        private readonly TextBlock percentText;
        private FlightRoute route = FlightRoute.Arrival;

        public FlightScene(Window window)
        {
            this.window = window;
            curtain = Find<TranslateTransform>("Curtain");
            stripeOffset = Find<TranslateTransform>("StripeOffset");
            markScale = Find<ScaleTransform>("MarkScale");
            markRotation = Find<RotateTransform>("MarkRotation");
            markPosition = Find<TranslateTransform>("MarkPosition");
            mark = Find<FrameworkElement>("Mark");
            journey = Find<FrameworkElement>("Journey");
            flownRoute = Find<Path>("FlownRoute");
            percentText = Find<TextBlock>("PercentText");
            BuildStripe(Find<Canvas>("StripeBars"));
            ShowRoute();
            PlaceMark();
        }

        /// <summary>窗口刚打开：尾翼从右侧滑入，标志随后落定</summary>
        public void Enter()
        {
            Motion.AnimateFrom(curtain, TranslateTransform.XProperty, CurtainHidden, 0, 760, Motion.EaseOut);
            Motion.AnimateFrom(mark, OpacityProperty, 0, 1, 260, Motion.EaseOut, 300);
            Motion.AnimateFrom(this, TakeoffProperty, 0.28, 0, 640, Motion.Settle, 300);
            RunStripe(StripeCycleMs * 3);
        }

        /// <summary>幕布盖住窗口，标志起飞到航线起点</summary>
        public async Task TakeOffAsync(FlightRoute nextRoute)
        {
            route = nextRoute;
            ShowRoute();
            journey.Visibility = Visibility.Visible;
            Motion.Animate(this, FlownFractionProperty, 0, 0, null);
            Motion.Animate(curtain, TranslateTransform.XProperty, CurtainCovering, 620, Motion.EaseInOut);
            Motion.Animate(this, TakeoffProperty, 1, 700, Motion.EaseInOut, 120);
            Motion.Animate(journey, OpacityProperty, 1, 260, Motion.EaseOut, 480);
            RunStripe(StripeCycleMs);
            await Motion.Wait(820);
        }

        /// <summary>飞到航线上的某处。每次都从当前位置出发，后一个目标自然接替前一个，因此不必等前一段飞完</summary>
        public Task FlyToAsync(double fraction, int durationMs)
        {
            Motion.Animate(this, FlownFractionProperty, fraction, durationMs, Motion.EaseInOut);
            return Motion.Wait(durationMs);
        }

        /// <summary>幕布退回成尾翼，露出下面的内容页；标志落回尾翼。卸载完成后标志已经飞走，不再回来</summary>
        public async Task LandAsync(bool isMarkReturning)
        {
            Motion.Animate(journey, OpacityProperty, 0, 200, Motion.EaseOut);
            Motion.Animate(curtain, TranslateTransform.XProperty, 0, 720, Motion.EaseInOut, 120);
            if (isMarkReturning)
            {
                Motion.Animate(this, TakeoffProperty, 0, 760, Motion.Settle, 200);
            }
            else
            {
                Motion.Animate(mark, OpacityProperty, 0, 160, Motion.EaseOut);
            }
            RunStripe(StripeCycleMs * 3);
            await Motion.Wait(420);
            journey.Visibility = Visibility.Hidden;
        }

        private static DependencyProperty RegisterPosition(string name)
        {
            return DependencyProperty.Register(name, typeof(double), typeof(FlightScene), new PropertyMetadata(0.0, (scene, change) => ((FlightScene)scene).PlaceMark()));
        }

        private T Find<T>(string name)
        {
            return (T)window.FindName(name);
        }

        private void PlaceMark()
        {
            double takeoff = (double)GetValue(TakeoffProperty);
            double flownFraction = (double)GetValue(FlownFractionProperty);
            Vector direction;
            Point routePosition = route.Locate(flownFraction, out direction);
            Point position = RestingPosition + (routePosition - RestingPosition) * takeoff;
            markPosition.X = position.X - mark.Width / 2;
            markPosition.Y = position.Y - mark.Height / 2;
            markScale.ScaleX = markScale.ScaleY = RestingScale + (FlyingScale - RestingScale) * takeoff;
            // 只取方向的一部分，信封微微抬头或低头，不会翻得看不出形状
            markRotation.Angle = Math.Atan2(direction.Y, direction.X) * 180 / Math.PI * 0.6 * takeoff;

            double flownLength = route.Length * flownFraction / flownRoute.StrokeThickness;
            flownRoute.StrokeDashArray = new DoubleCollection { flownLength, route.Length };
            flownRoute.Visibility = flownFraction > 0 ? Visibility.Visible : Visibility.Hidden;
            percentText.Text = Math.Round(flownFraction * 100).ToString(CultureInfo.InvariantCulture);
        }

        private void ShowRoute()
        {
            Find<Path>("PlannedRoute").Data = route.Path;
            flownRoute.Data = route.Path;
            ShowMarker("DepartureMarker", "DepartureText", route.Start, route.StartName);
            ShowMarker("ArrivalMarker", "ArrivalText", route.End, route.EndName);
        }

        private void ShowMarker(string markerName, string textName, Point position, string placeName)
        {
            FrameworkElement marker = Find<FrameworkElement>(markerName);
            Canvas.SetLeft(marker, position.X - MarkerRadius);
            Canvas.SetTop(marker, position.Y - MarkerRadius);

            TextBlock text = Find<TextBlock>(textName);
            text.Text = placeName ?? "";
            text.Measure(new Size(double.PositiveInfinity, double.PositiveInfinity));
            Canvas.SetLeft(text, position.X - text.DesiredSize.Width / 2);
            Canvas.SetTop(text, position.Y + MarkerNameGap);
        }

        private void BuildStripe(Canvas bars)
        {
            Brush[] brushes = { (Brush)window.FindResource("SignalBrush"), (Brush)window.FindResource("BodyBrush") };
            double height = ((FrameworkElement)bars.Parent).Height;
            // 左侧多铺两个周期，向右流动时不会露出空白
            int index = -4;
            for (double left = StripeBarWidth * 2 * index; left < window.Width; left += StripeBarWidth * 2, index += 1)
            {
                bars.Children.Add(new Polygon
                {
                    Fill = brushes[Math.Abs(index) % brushes.Length],
                    Points = new PointCollection { new Point(left + StripeSlant, 0), new Point(left + StripeSlant + StripeBarWidth, 0), new Point(left + StripeBarWidth, height), new Point(left, height) },
                });
            }
        }

        private void RunStripe(int cycleMs)
        {
            if (Motion.IsEnabled)
            {
                double offset = stripeOffset.X % StripePeriod;
                stripeOffset.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(offset, offset + StripePeriod, TimeSpan.FromMilliseconds(cycleMs)) { RepeatBehavior = RepeatBehavior.Forever });
            }
        }
    }
}

using System.Windows;
using System.Windows.Media;

namespace VolantMail.Setup
{
    /// <summary>信封标志飞行的航线。安装时飞进这台电脑，卸载时从这台电脑飞走</summary>
    internal sealed class FlightRoute
    {
        public static readonly FlightRoute Arrival = new FlightRoute(new Point(84, 312), new Point(330, 128), new Point(636, 312), "安装包", "这台电脑");
        /// <summary>终点在窗口之外，因此没有名称</summary>
        public static readonly FlightRoute Departure = new FlightRoute(new Point(84, 312), new Point(480, 318), new Point(800, 96), "这台电脑", null);

        public readonly PathGeometry Path;
        public readonly Point Start;
        public readonly Point End;
        public readonly string StartName;
        public readonly string EndName;
        public readonly double Length;

        private const int MeasureSteps = 200;

        private FlightRoute(Point start, Point control, Point end, string startName, string endName)
        {
            Start = start;
            End = end;
            StartName = startName;
            EndName = endName;
            Path = new PathGeometry(new[] { new PathFigure(start, new[] { new QuadraticBezierSegment(control, end, true) }, false) });
            Path.Freeze();
            Length = Measure();
        }

        /// <summary>航线上某处的位置与方向</summary>
        public Point Locate(double fraction, out Vector direction)
        {
            Point position;
            Point tangent;
            Path.GetPointAtFractionLength(fraction, out position, out tangent);
            direction = new Vector(tangent.X, tangent.Y);
            return position;
        }

        private double Measure()
        {
            double length = 0;
            Vector direction;
            Point previous = Start;
            for (int step = 1; step <= MeasureSteps; step += 1)
            {
                Point current = Locate((double)step / MeasureSteps, out direction);
                length += (current - previous).Length;
                previous = current;
            }
            return length;
        }
    }
}

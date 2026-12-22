using System.Drawing;
using System.Windows.Forms;
using System.Windows.Forms.Layout;

namespace VolantMail.Launcher
{
    /// <summary>条目自上而下排成一列，彼此相接，四周不留边。系统自带的排法会给不同种类的条目加上不一样的边距，机身无法铺满</summary>
    internal sealed class TrayMenuLayout : LayoutEngine
    {
        public override bool Layout(object container, LayoutEventArgs layoutEventArguments)
        {
            TrayMenu menu = (TrayMenu)container;
            int top = 0;
            foreach (ToolStripItem item in menu.Items)
            {
                menu.MoveItem(item, new Point(0, top));
                top += item.Height;
            }
            return false;
        }
    }
}

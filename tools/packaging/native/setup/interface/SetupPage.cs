using System;

namespace VolantMail.Setup
{
    /// <summary>窗口上的一页：说什么、可以选什么、按钮做什么。没有填写的部分不显示</summary>
    internal sealed class SetupPage
    {
        public string Title;
        public string Description;
        /// <summary>需要用户留意的情况，以醒目的颜色显示</summary>
        public string Notice;
        public string Location;
        /// <summary>为空时安装位置不可更改</summary>
        public Action OnChangeLocation;
        public string OptionText;
        public bool IsOptionChecked;
        /// <summary>勾选变化时调用，返回主要按钮此时应当显示的文字</summary>
        public Func<bool, string> OnOptionChange;
        public string PrimaryText;
        public Action OnPrimary;
        public string SecondaryText;
        public Action OnSecondary;
    }
}

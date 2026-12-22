namespace VolantMail.Setup
{
    /// <summary>安装或卸载进行到哪一步</summary>
    internal sealed class SetupProgress
    {
        public readonly string Description;
        /// <summary>这一步结束时的总进度，0 到 1</summary>
        public readonly double Fraction;

        public SetupProgress(string description, double fraction)
        {
            Description = description;
            Fraction = fraction;
        }
    }
}

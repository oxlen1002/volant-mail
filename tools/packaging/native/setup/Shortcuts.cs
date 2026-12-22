using System.IO;

namespace VolantMail.Setup
{
    /// <summary>桌面与开始菜单里的入口。1.0.0 使用中文名称，更新与卸载时要一并处理，否则会留下打不开的图标</summary>
    internal sealed class Shortcuts
    {
        private const string Extension = ".lnk";

        private readonly SystemLocations locations;
        private readonly InstallationFiles files;

        public Shortcuts(SystemLocations locations, InstallationFiles files)
        {
            this.locations = locations;
            this.files = files;
        }

        /// <summary>桌面上是否放着本程序的快捷方式，不论叫哪个名字</summary>
        public bool IsOnDesktop
        {
            get { return Shortcut.PointsTo(CurrentPath(locations.Desktop), files.Launcher) || Shortcut.PointsTo(RetiredPath(locations.Desktop), files.RetiredLauncher); }
        }

        /// <summary>开始菜单是平时打开程序的入口，放不进去时抛出异常</summary>
        public void AddToStartMenu()
        {
            Shortcut.Create(CurrentPath(locations.StartMenu), files.Launcher);
        }

        public void AddToDesktop()
        {
            Shortcut.Create(CurrentPath(locations.Desktop), files.Launcher);
        }

        public void RemoveAll()
        {
            Shortcut.DeleteIfPointsTo(CurrentPath(locations.Desktop), files.Launcher);
            Shortcut.DeleteIfPointsTo(CurrentPath(locations.StartMenu), files.Launcher);
            RemoveRetired();
        }

        /// <summary>清掉旧名称的快捷方式</summary>
        public void RemoveRetired()
        {
            Shortcut.DeleteIfPointsTo(RetiredPath(locations.Desktop), files.RetiredLauncher);
            Shortcut.DeleteIfPointsTo(RetiredPath(locations.StartMenu), files.RetiredLauncher);
        }

        /// <summary>固定在任务栏上的图标不能由程序增减，只把指向旧启动器的改为指向新的</summary>
        public void RetargetTaskbarPins()
        {
            if (!Directory.Exists(locations.TaskbarPins))
            {
                return;
            }
            foreach (string pinPath in Directory.GetFiles(locations.TaskbarPins, "*" + Extension))
            {
                if (Shortcut.PointsTo(pinPath, files.RetiredLauncher))
                {
                    Shortcut.Create(pinPath, files.Launcher);
                }
            }
        }

        private static string CurrentPath(string directory)
        {
            return Path.Combine(directory, BuildInfo.ProductName + Extension);
        }

        private static string RetiredPath(string directory)
        {
            return Path.Combine(directory, InstallationFiles.RetiredProductName + Extension);
        }
    }
}

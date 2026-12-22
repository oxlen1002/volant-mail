using System.IO;
using System.Reflection;

namespace VolantMail
{
    /// <summary>编译时内嵌在 exe 里的文件</summary>
    internal static class EmbeddedResource
    {
        public static bool Exists(string name)
        {
            return Assembly.GetExecutingAssembly().GetManifestResourceInfo(name) != null;
        }

        public static Stream Open(string name)
        {
            return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        }
    }
}

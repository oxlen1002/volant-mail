using System;
using System.IO;

namespace VolantMail.Packaging
{
    /// <summary>打包时使用的小工具：把一个目录做成归档。只在开发机上运行，不会随成品发布</summary>
    internal static class Program
    {
        private static int Main(string[] arguments)
        {
            if (arguments.Length != 3)
            {
                Console.Error.WriteLine("用法：packer <源目录> <解开后的目录名> <归档文件>");
                return 1;
            }
            using (FileStream output = File.Create(arguments[2]))
            {
                PackageArchive.Create(arguments[0], arguments[1], output);
            }
            return 0;
        }
    }
}

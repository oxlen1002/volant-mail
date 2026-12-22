using System;
using System.IO;
using System.Text;

namespace VolantMail
{
    /// <summary>
    /// 从命令行带重定向启动时，用来输出结果与错误；双击启动时没有控制台，写入的内容会被丢弃。
    /// 一律使用 UTF-8，不受系统代码页影响。
    /// </summary>
    internal static class StandardStreams
    {
        public static void WriteOutput(string text)
        {
            Write(Console.OpenStandardOutput(), text);
        }

        public static void WriteError(string text)
        {
            Write(Console.OpenStandardError(), text);
        }

        private static void Write(Stream stream, string text)
        {
            byte[] content = new UTF8Encoding(false).GetBytes(text + Environment.NewLine);
            try
            {
                stream.Write(content, 0, content.Length);
                stream.Flush();
            }
            catch (IOException)
            {
                // 对方已经不再读取，不影响启动
            }
        }
    }
}

using System.Collections.Generic;
using System.Linq;

namespace VolantMail
{
    /// <summary>拼接传给其他程序的命令行</summary>
    internal static class CommandLine
    {
        /// <summary>逐个加上引号，带空格的路径才不会被拆开。这里传递的内容都不含引号，也不以反斜杠结尾，不需要转义</summary>
        public static string Join(IEnumerable<string> arguments)
        {
            return string.Join(" ", arguments.Select(argument => "\"" + argument + "\""));
        }
    }
}

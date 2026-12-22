using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;

namespace VolantMail.Launcher
{
    /// <summary>
    /// 服务请本程序去做的事，每行一条 JSON。类型与字段见 apps/server/src/desktop/desktop-host.ts，两边必须一致。
    /// 各类型的字段合在一起，用不到的保持默认值。
    /// </summary>
    [DataContract]
    internal sealed class HostInstruction
    {
        public const string Started = "started";
        public const string ShowWindow = "show-window";
        public const string WatchWindow = "watch-window";
        public const string CloseWindows = "close-windows";
        public const string UpdateTray = "update-tray";
        public const string Notify = "notify";
        public const string SetLoginItem = "set-login-item";

        private static readonly DataContractJsonSerializer Serializer = new DataContractJsonSerializer(typeof(HostInstruction));

        [DataMember(Name = "type")]
        public string Type { get; private set; }

        [DataMember(Name = "launchUrl")]
        public string LaunchUrl { get; private set; }

        [DataMember(Name = "profileDirectory")]
        public string ProfileDirectory { get; private set; }

        [DataMember(Name = "isResident")]
        public bool IsResident { get; private set; }

        [DataMember(Name = "browserPath")]
        public string BrowserPath { get; private set; }

        [DataMember(Name = "arguments")]
        public string[] Arguments { get; private set; }

        [DataMember(Name = "unreadCount")]
        public int UnreadCount { get; private set; }

        [DataMember(Name = "statusText")]
        public string StatusText { get; private set; }

        [DataMember(Name = "title")]
        public string Title { get; private set; }

        [DataMember(Name = "text")]
        public string Text { get; private set; }

        [DataMember(Name = "messageId")]
        public long? MessageId { get; private set; }

        [DataMember(Name = "isEnabled")]
        public bool IsEnabled { get; private set; }

        /// <summary>不是指令的内容返回 null，例如某个依赖意外打印的文字</summary>
        public static HostInstruction Parse(string line)
        {
            using (MemoryStream content = new MemoryStream(Encoding.UTF8.GetBytes(line)))
            {
                try
                {
                    return (HostInstruction)Serializer.ReadObject(content);
                }
                catch (SerializationException)
                {
                    return null;
                }
            }
        }
    }

    /// <summary>转告服务的用户操作与窗口变化。用不到的字段也会写出，对方只读取需要的</summary>
    [DataContract]
    internal sealed class HostReport
    {
        public static readonly HostReport Compose = new HostReport("compose");
        public static readonly HostReport Synchronize = new HostReport("synchronize");
        public static readonly HostReport Exit = new HostReport("exit");
        public static readonly HostReport WindowsClosed = new HostReport("windows-closed");

        private static readonly DataContractJsonSerializer Serializer = new DataContractJsonSerializer(typeof(HostReport));

        private HostReport(string type)
        {
            Type = type;
        }

        [DataMember(Name = "type")]
        public string Type { get; private set; }

        [DataMember(Name = "messageId")]
        public long? MessageId { get; private set; }

        [DataMember(Name = "isShown")]
        public bool IsShown { get; private set; }

        /// <summary>打开窗口；messageId 不为空时，界面随后会打开那封邮件</summary>
        public static HostReport Open(long? messageId)
        {
            return new HostReport("open") { MessageId = messageId };
        }

        public static HostReport WindowShown(bool isShown)
        {
            return new HostReport("window-shown") { IsShown = isShown };
        }

        public string ToJson()
        {
            using (MemoryStream content = new MemoryStream())
            {
                Serializer.WriteObject(content, this);
                return Encoding.UTF8.GetString(content.ToArray());
            }
        }
    }
}

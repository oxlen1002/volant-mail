using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using VolantMail.Packaging;

namespace VolantMail
{
    /// <summary>免安装版与安装包内嵌的全部程序文件：运行环境，以及本程序自己</summary>
    internal sealed class EmbeddedPackages : IDisposable
    {
        public readonly IList<PackageArchive> All;

        private readonly IList<Stream> streams;

        private EmbeddedPackages(IList<Stream> streams)
        {
            this.streams = streams;
            All = streams.Select(PackageArchive.Open).ToArray();
        }

        public static bool Exist
        {
            get { return EmbeddedResource.Exists(BuildInfo.RuntimeResource); }
        }

        /// <summary>解开后占用的空间</summary>
        public long UnpackedBytes
        {
            get { return All.Sum(archive => archive.UnpackedBytes); }
        }

        public static EmbeddedPackages Open()
        {
            return new EmbeddedPackages(new[] { EmbeddedResource.Open(BuildInfo.RuntimeResource), EmbeddedResource.Open(BuildInfo.ApplicationResource) });
        }

        public void Dispose()
        {
            foreach (Stream stream in streams)
            {
                stream.Dispose();
            }
        }
    }
}

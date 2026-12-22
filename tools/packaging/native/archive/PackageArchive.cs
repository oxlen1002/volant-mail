using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace VolantMail.Packaging
{
    internal sealed class PackedFile
    {
        public readonly string RelativePath;
        public readonly int SizeBytes;

        public PackedFile(string relativePath, int sizeBytes)
        {
            RelativePath = relativePath;
            SizeBytes = sizeBytes;
        }
    }

    /// <summary>
    /// 内嵌在 exe 里的一组文件。清单放在最前面且不压缩，日常启动只读清单就能确认文件是否齐全；
    /// 内容合并成一整块再压缩，小文件之间重复的部分也能消掉。
    /// </summary>
    internal sealed class PackageArchive
    {
        private const int FormatVersion = 1;

        /// <summary>解开后的目录名，含版本与内容摘要，内容一变就会使用新目录</summary>
        public readonly string DirectoryName;

        private readonly IList<PackedFile> files;
        private readonly Stream stream;
        private readonly long contentPosition;

        private PackageArchive(string directoryName, IList<PackedFile> files, Stream stream)
        {
            DirectoryName = directoryName;
            this.files = files;
            this.stream = stream;
            contentPosition = stream.Position;
        }

        public static PackageArchive Open(Stream stream)
        {
            BinaryReader reader = new BinaryReader(stream);
            if (reader.ReadInt32() != FormatVersion)
            {
                throw new InvalidDataException("程序文件的格式无法识别，请重新下载");
            }
            string directoryName = reader.ReadString();
            PackedFile[] files = new PackedFile[reader.ReadInt32()];
            for (int index = 0; index < files.Length; index += 1)
            {
                string relativePath = reader.ReadString();
                files[index] = new PackedFile(relativePath, reader.ReadInt32());
            }
            return new PackageArchive(directoryName, files, stream);
        }

        public static void Create(string sourceDirectory, string directoryName, Stream output)
        {
            string root = Path.GetFullPath(sourceDirectory).TrimEnd('\\') + "\\";
            string[] paths = Directory.GetFiles(root, "*", SearchOption.AllDirectories);
            Array.Sort(paths, StringComparer.Ordinal);

            MemoryStream content = new MemoryStream();
            BinaryWriter writer = new BinaryWriter(output);
            writer.Write(FormatVersion);
            writer.Write(directoryName);
            writer.Write(paths.Length);
            foreach (string path in paths)
            {
                byte[] fileContent = File.ReadAllBytes(path);
                content.Write(fileContent, 0, fileContent.Length);
                writer.Write(path.Substring(root.Length));
                writer.Write(fileContent.Length);
            }
            writer.Write(SystemCompression.Compress(content.ToArray()));
            writer.Flush();
        }

        /// <summary>解开后占用的空间</summary>
        public long UnpackedBytes
        {
            get { return files.Sum(file => (long)file.SizeBytes); }
        }

        public bool MatchesFilesIn(string directory)
        {
            return files.All(file =>
            {
                FileInfo existingFile = new FileInfo(Path.Combine(directory, file.RelativePath));
                return existingFile.Exists && existingFile.Length == file.SizeBytes;
            });
        }

        public void ExtractTo(string directory)
        {
            stream.Position = contentPosition;
            byte[] compressedContent = new BinaryReader(stream).ReadBytes((int)(stream.Length - contentPosition));
            byte[] content = SystemCompression.Decompress(compressedContent, files.Sum(file => file.SizeBytes));
            int offset = 0;
            foreach (PackedFile file in files)
            {
                string path = Path.Combine(directory, file.RelativePath);
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                using (FileStream target = File.Create(path))
                {
                    target.Write(content, offset, file.SizeBytes);
                }
                offset += file.SizeBytes;
            }
        }
    }
}

using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

// exe 常常直接从下载目录运行，系统组件一律只从系统目录加载，防止旁边被放入同名 DLL
[assembly: DefaultDllImportSearchPaths(DllImportSearchPath.System32)]

namespace VolantMail.Packaging
{
    /// <summary>
    /// Windows 8 起自带的 LZMS 压缩。压缩率接近 7-Zip，解压由系统原生完成，启动器因此不必附带解压库。
    /// </summary>
    internal static class SystemCompression
    {
        private const uint LzmsAlgorithm = 5;
        private const int BlockSizeOption = 1;
        /// <summary>系统允许的最大分块。使用默认分块时成品会大出三成</summary>
        private const uint LargestBlockSize = 64 * 1024 * 1024;
        /// <summary>内容无法再压缩时，结果会比原文略大</summary>
        private const int OutputMargin = 1024 * 1024;

        public static byte[] Compress(byte[] content)
        {
            IntPtr compressor;
            Ensure(CreateCompressor(LzmsAlgorithm, IntPtr.Zero, out compressor));
            try
            {
                uint blockSize = LargestBlockSize;
                Ensure(SetCompressorInformation(compressor, BlockSizeOption, ref blockSize, new UIntPtr(sizeof(uint))));
                byte[] compressedContent = new byte[content.Length + OutputMargin];
                UIntPtr compressedSize;
                Ensure(Compress(compressor, content, ToSize(content), compressedContent, ToSize(compressedContent), out compressedSize));
                Array.Resize(ref compressedContent, (int)compressedSize.ToUInt32());
                return compressedContent;
            }
            finally
            {
                CloseCompressor(compressor);
            }
        }

        public static byte[] Decompress(byte[] compressedContent, int originalSize)
        {
            IntPtr decompressor;
            Ensure(CreateDecompressor(LzmsAlgorithm, IntPtr.Zero, out decompressor));
            try
            {
                byte[] content = new byte[originalSize];
                UIntPtr contentSize;
                Ensure(Decompress(decompressor, compressedContent, ToSize(compressedContent), content, ToSize(content), out contentSize));
                return content;
            }
            finally
            {
                CloseDecompressor(decompressor);
            }
        }

        private static UIntPtr ToSize(byte[] content)
        {
            return new UIntPtr((uint)content.Length);
        }

        private static void Ensure(bool isSuccessful)
        {
            if (!isSuccessful)
            {
                throw new Win32Exception();
            }
        }

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool CreateCompressor(uint algorithm, IntPtr allocationRoutines, out IntPtr compressor);

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool SetCompressorInformation(IntPtr compressor, int option, ref uint value, UIntPtr valueSize);

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool Compress(IntPtr compressor, byte[] content, UIntPtr contentSize, byte[] output, UIntPtr outputSize, out UIntPtr compressedSize);

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool CloseCompressor(IntPtr compressor);

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool CreateDecompressor(uint algorithm, IntPtr allocationRoutines, out IntPtr decompressor);

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool Decompress(IntPtr decompressor, byte[] content, UIntPtr contentSize, byte[] output, UIntPtr outputSize, out UIntPtr decompressedSize);

        [DllImport("cabinet.dll", SetLastError = true)]
        private static extern bool CloseDecompressor(IntPtr decompressor);
    }
}

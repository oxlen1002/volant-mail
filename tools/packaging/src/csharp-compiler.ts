import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

/** Windows 自带的 .NET Framework 4.8，编译与运行都用它，打包机与用户的电脑都不必另外安装 */
const FRAMEWORK_DIR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
/** 只支持到 C# 5 的语法 */
const COMPILER_PATH = path.join(FRAMEWORK_DIR, 'csc.exe');

/** 使用 WPF 界面的程序需要额外引用的系统组件 */
export const WPF_REFERENCES = [
  `/lib:${path.join(FRAMEWORK_DIR, 'WPF')}`,
  ...['PresentationFramework', 'PresentationCore', 'WindowsBase', 'System.Xaml'].map((assemblyName) => `/reference:${assemblyName}.dll`),
];

interface CSharpProgram {
  sources: string[];
  outputPath: string;
  kind: 'console' | 'window';
  compilerOptions?: string[];
}

export async function compileCSharp({ sources, outputPath, kind, compilerOptions = [] }: CSharpProgram): Promise<void> {
  const commandArguments = [
    '/nologo',
    '/utf8output',
    '/codepage:65001',
    '/platform:x64',
    '/optimize+',
    '/warnaserror+',
    `/target:${kind === 'window' ? 'winexe' : 'exe'}`,
    `/out:${outputPath}`,
    ...compilerOptions,
    ...sources,
  ];
  try {
    await promisify(execFile)(COMPILER_PATH, commandArguments, { windowsHide: true });
  } catch (error) {
    const compilerOutput = (error as { stdout?: string }).stdout?.trim();
    throw new Error(`编译 ${path.basename(outputPath)} 失败：\n${compilerOutput || String(error)}`, { cause: error });
  }
}

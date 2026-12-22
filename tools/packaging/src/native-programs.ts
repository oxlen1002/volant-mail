import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PRODUCT_DESCRIPTION, PRODUCT_NAME } from '@volant/shared/brand';
import { compileCSharp, WPF_REFERENCES } from './csharp-compiler.ts';
import type { PackageArchive } from './package-archiver.ts';
import { ICON_FILE, NATIVE_SOURCE_DIR } from './packaging-paths.ts';

/** 内嵌文件在程序里的名称。C# 一侧通过生成的 BuildInfo 使用同一份 */
const RESOURCE_NAMES = {
  runtime: 'runtime.pack',
  application: 'application.pack',
  launcher: 'launcher.exe',
  uninstaller: 'uninstaller.exe',
  setupLayout: 'SetupWindow.xaml',
} as const;
type ResourceName = (typeof RESOURCE_NAMES)[keyof typeof RESOURCE_NAMES];

/** 各程序由哪些源码目录组成。shared 与 archive 被所有程序共用 */
const COMMON_DIRECTORIES = ['shared', 'archive'];
const SETUP_LAYOUT_FILE = path.join(NATIVE_SOURCE_DIR, 'setup', 'interface', 'SetupWindow.xaml');

export interface ReleasePackages {
  version: string;
  runtime: PackageArchive;
  application: PackageArchive;
}

export interface ReleasePaths {
  portable: string;
  setup: string;
}

interface NativeProgram {
  /** 编译时的临时文件放在以它命名的目录里，互不覆盖 */
  key: string;
  /** 显示在文件属性与任务管理器里。启动器的还会作为系统通知的来源显示给用户 */
  title: string;
  sourceDirectory: 'launcher' | 'setup';
  resources: Partial<Record<ResourceName, string>>;
  outputPath: string;
}

/** 产品名与版本的唯一出处是项目代码，编译前据此生成 C# 用到的常量与文件属性 */
function renderBuildInfo(title: string, { version, runtime, application }: ReleasePackages): string {
  // 程序集版本只接受数字，去掉 -beta 之类的后缀
  const numericVersion = `${version.replace(/-.*$/, '')}.0`;
  const attributes = {
    AssemblyTitle: title,
    AssemblyProduct: PRODUCT_NAME,
    AssemblyDescription: PRODUCT_DESCRIPTION,
    AssemblyVersion: numericVersion,
    AssemblyFileVersion: numericVersion,
    AssemblyInformationalVersion: version,
  };
  const constants = {
    ProductName: PRODUCT_NAME,
    Description: PRODUCT_DESCRIPTION,
    Version: version,
    RuntimeResource: RESOURCE_NAMES.runtime,
    ApplicationResource: RESOURCE_NAMES.application,
    LauncherResource: RESOURCE_NAMES.launcher,
    UninstallerResource: RESOURCE_NAMES.uninstaller,
    SetupLayoutResource: RESOURCE_NAMES.setupLayout,
    RuntimeDirectory: runtime.directoryName,
    ApplicationDirectory: application.directoryName,
  };
  return `using System.Reflection;

${Object.entries(attributes).map(([name, value]) => `[assembly: ${name}(${JSON.stringify(value)})]`).join('\n')}

namespace VolantMail
{
    internal static class BuildInfo
    {
${Object.entries(constants).map(([name, value]) => `        public const string ${name} = ${JSON.stringify(value)};`).join('\n')}
    }
}
`;
}

async function listSources(directories: string[]): Promise<string[]> {
  const sources = await Promise.all(
    directories.map(async (directory) => {
      const sourceDir = path.join(NATIVE_SOURCE_DIR, directory);
      const fileNames = await readdir(sourceDir, { recursive: true });
      return fileNames.filter((fileName) => fileName.endsWith('.cs')).map((fileName) => path.join(sourceDir, fileName));
    }),
  );
  return sources.flat();
}

/**
 * 编译两种成品。免安装版与安装版的启动器是同一份代码，安装包与卸载程序也是同一份代码，
 * 区别只在于有没有内嵌程序文件。
 */
export async function compileReleasePrograms(packages: ReleasePackages, outputPaths: ReleasePaths, workDir: string): Promise<void> {
  async function compile({ key, title, sourceDirectory, resources, outputPath }: NativeProgram): Promise<void> {
    const programDir = path.join(workDir, key);
    const buildInfoPath = path.join(programDir, 'BuildInfo.cs');
    await mkdir(programDir, { recursive: true });
    await writeFile(buildInfoPath, renderBuildInfo(title, packages));
    await compileCSharp({
      sources: [...(await listSources([sourceDirectory, ...COMMON_DIRECTORIES])), buildInfoPath],
      outputPath,
      kind: 'window',
      compilerOptions: [
        `/win32icon:${ICON_FILE}`,
        `/win32manifest:${path.join(NATIVE_SOURCE_DIR, 'shared', 'app.manifest')}`,
        ...(sourceDirectory === 'setup' ? WPF_REFERENCES : []),
        ...Object.entries(resources).map(([resourceName, filePath]) => `/resource:${filePath},${resourceName}`),
      ],
    });
  }

  const packageResources = { [RESOURCE_NAMES.runtime]: packages.runtime.path, [RESOURCE_NAMES.application]: packages.application.path };
  const setupResources = { [RESOURCE_NAMES.setupLayout]: SETUP_LAYOUT_FILE };
  const installedLauncherPath = path.join(workDir, 'installed-launcher.exe');
  const uninstallerPath = path.join(workDir, 'uninstaller.exe');
  await Promise.all([
    compile({ key: 'portable', title: PRODUCT_NAME, sourceDirectory: 'launcher', resources: packageResources, outputPath: outputPaths.portable }),
    compile({ key: 'installed-launcher', title: PRODUCT_NAME, sourceDirectory: 'launcher', resources: {}, outputPath: installedLauncherPath }),
    compile({ key: 'uninstaller', title: `卸载 ${PRODUCT_NAME}`, sourceDirectory: 'setup', resources: setupResources, outputPath: uninstallerPath }),
  ]);
  await compile({
    key: 'setup',
    title: `${PRODUCT_NAME} 安装程序`,
    sourceDirectory: 'setup',
    resources: {
      ...packageResources,
      ...setupResources,
      [RESOURCE_NAMES.launcher]: installedLauncherPath,
      [RESOURCE_NAMES.uninstaller]: uninstallerPath,
    },
    outputPath: outputPaths.setup,
  });
}

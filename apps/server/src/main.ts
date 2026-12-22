import { PRODUCT_NAME } from '@volant/shared/brand';
import { Application } from './application.ts';
import { type AppConfig, loadAppConfig } from './config/app-config.ts';
import { openIndependentAppWindow, waitForAppWindowsToClose } from './desktop/app-window.ts';
import { openInSystemBrowser } from './desktop/external-opener.ts';
import { acquireInstanceLock, stopRunningInstance } from './desktop/instance-lock.ts';
import { adoptLegacyDataDir } from './storage/legacy-installation.ts';
import { removeLocalData } from './storage/local-data-removal.ts';

/** 由安装包在更新与卸载时调用，做完就退出，不启动服务 */
const MAINTENANCE_COMMANDS = new Map<string, (dataDir: string) => Promise<void>>([
  ['--quit', stopRunningInstance],
  ['--remove-data', removeData],
]);

let application: Application | null = null;
let launchUrl = Promise.withResolvers<string>();
/** 安装包请本实例退出时兑现。启动途中收到的请求会在启动完成后立即执行 */
const exitRequest = Promise.withResolvers<void>();

try {
  await run(process.argv.slice(2));
} catch (error) {
  // 终端与 exe 的启动器会把这句话原样显示给用户；带堆栈的完整错误写在日志里
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

async function run(commandArguments: string[]): Promise<void> {
  const config = loadAppConfig(process.env, commandArguments);
  const maintain = commandArguments.map((argument) => MAINTENANCE_COMMANDS.get(argument)).find((command) => command !== undefined);
  await (maintain ? maintain(config.dataDir) : launch(config));
}

async function launch(config: AppConfig): Promise<void> {
  config.dataDir = adoptLegacyDataDir(config.dataDir);
  const lock = await acquireInstanceLock(config.dataDir, {
    waitForLaunchUrl: () => {
      application?.expectWindow();
      return launchUrl.promise;
    },
    exit: exitRequest.resolve,
  });
  if (lock.isPrimary) {
    await runPrimary(config, lock.release);
  } else {
    await reuseRunningInstance(config, lock.launchUrl);
  }
}

async function runPrimary(config: AppConfig, releaseLock: () => Promise<void>): Promise<void> {
  const primary = await Application.create(config);
  await primary.start();
  application = primary;
  launchUrl.resolve(primary.launchUrl);

  const exit = async (): Promise<void> => {
    // 退出途中不再交出入口：此时再次启动的进程会等到运行锁释放，然后自己完整启动
    launchUrl = Promise.withResolvers<string>();
    await primary.shutdown();
    await releaseLock();
    process.exit(0);
  };
  void exitRequest.promise.then(exit);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => void exit());
  }
  process.on('unhandledRejection', (reason) => {
    primary.container.logger.error({ err: reason }, '出现未处理的异步错误');
  });

  const isWindowOpen = config.shouldOpenWindow && (await primary.openWindow(() => void exit()));
  const exitHint = isWindowOpen ? '关闭窗口后会自动退出，也可以按 Ctrl+C。' : '请在浏览器打开上面的地址，按 Ctrl+C 退出。';
  console.log(`${PRODUCT_NAME}已启动：${primary.launchUrl}\n${exitHint}`);
}

/** 重复启动时不再创建第二个服务，只为已有实例再打开一个窗口 */
async function reuseRunningInstance(config: AppConfig, runningLaunchUrl: string): Promise<void> {
  if (!config.shouldOpenWindow) {
    console.log(`${PRODUCT_NAME}已在运行：${runningLaunchUrl}`);
    return;
  }
  // 浏览器启动失败与没有浏览器同样处理，改用系统默认的浏览器
  const isWindowOpen = await openIndependentAppWindow(runningLaunchUrl, config.dataDir).catch(() => false);
  if (!isWindowOpen) {
    await openInSystemBrowser(runningLaunchUrl);
  }
}

/** 数据库与窗口资料正在使用时删不掉，因此先让服务退出，再等窗口关闭 */
async function removeData(dataDir: string): Promise<void> {
  await stopRunningInstance(dataDir);
  await waitForAppWindowsToClose(dataDir);
  await removeLocalData(dataDir);
}

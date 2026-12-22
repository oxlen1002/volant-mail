import { PRODUCT_NAME } from '@volant/shared/brand';
import { Application } from './application.ts';
import { type AppConfig, loadAppConfig } from './config/app-config.ts';
import { getWindowProfileDir, resolveWindowCommand, waitForAppWindowsToClose, type WindowCommand } from './desktop/app-window.ts';
import { DesktopHost } from './desktop/desktop-host.ts';
import { openInSystemBrowser } from './desktop/external-opener.ts';
import { startIndependentProcess } from './desktop/independent-process.ts';
import { acquireInstanceLock, type InstanceLockResult, type InstanceRequestHandlers, stopRunningInstance } from './desktop/instance-lock.ts';
import { isEarlierInstance } from './desktop/running-instance.ts';
import { adoptLegacyDataDir } from './storage/legacy-installation.ts';
import { removeLocalData } from './storage/local-data-removal.ts';

/** 由安装包在更新与卸载时调用，做完就退出，不启动服务 */
const MAINTENANCE_COMMANDS = new Map<string, (dataDir: string) => Promise<void>>([
  ['--quit', stopRunningInstance],
  ['--remove-data', removeData],
]);

let application: Application | null = null;
let launchUrl = Promise.withResolvers<string>();
/** 安装包、托盘菜单或窗口关闭要求退出时兑现。启动途中收到的请求会在启动完成后立即执行 */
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
  // 标准输入输出此后只用于与桌面程序通信，不能再打印普通文字
  const host = config.hasDesktopHost ? new DesktopHost(process.stdin, process.stdout) : null;
  const lock = await acquireNewestLock(config.dataDir, { waitForLaunchUrl: receiveLatecomer, exit: exitRequest.resolve });
  if (lock.isPrimary) {
    await runPrimary(config, host, lock.release);
  } else {
    await reuseRunningInstance(config, host, lock.launchUrl);
  }
}

/** 用户重复启动时，后来的进程来取入口地址，随后由它唤起或打开窗口 */
async function receiveLatecomer(): Promise<string> {
  await launchUrl.promise;
  await application?.expectWindow();
  // 等待期间本实例可能已经开始退出，以此刻的入口为准
  return launchUrl.promise;
}

/** 更早的版本还在运行时请它退出，由本进程接手 */
async function acquireNewestLock(dataDir: string, handlers: InstanceRequestHandlers): Promise<InstanceLockResult> {
  const lock = await acquireInstanceLock(dataDir, handlers);
  if (lock.isPrimary || !(await isEarlierInstance(lock.launchUrl))) {
    return lock;
  }
  await stopRunningInstance(dataDir);
  return acquireInstanceLock(dataDir, handlers);
}

async function runPrimary(config: AppConfig, host: DesktopHost | null, releaseLock: () => Promise<void>): Promise<void> {
  const primary = await Application.create(config, { host, requestExit: exitRequest.resolve });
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
  // 双击启动时没有终端，崩溃的原因只能从日志里找
  process.on('uncaughtExceptionMonitor', (error) => {
    primary.container.logger.fatal({ err: error }, '程序崩溃');
  });

  const isWindowOpen = config.shouldOpenWindow && (await primary.openWindow());
  if (!host) {
    const exitHint = isWindowOpen ? '关闭窗口后会自动退出，也可以按 Ctrl+C。' : '请在浏览器打开上面的地址，按 Ctrl+C 退出。';
    console.log(`${PRODUCT_NAME} 已启动：${primary.launchUrl}\n${exitHint}`);
  }
}

/** 重复启动时不再创建第二个服务，只为已有实例唤起或打开窗口 */
async function reuseRunningInstance(config: AppConfig, host: DesktopHost | null, runningLaunchUrl: string): Promise<void> {
  const profileDirectory = getWindowProfileDir(config.dataDir);
  host?.send({ type: 'started', launchUrl: runningLaunchUrl, profileDirectory, isResident: false });
  if (config.shouldOpenWindow) {
    const command = resolveWindowCommand(runningLaunchUrl, config.dataDir);
    const isShown = command !== null && (await (host ? host.showWindow(command) : openIndependentWindow(command)));
    if (!isShown) {
      await openInSystemBrowser(runningLaunchUrl);
    }
  } else if (!host) {
    console.log(`${PRODUCT_NAME} 已在运行：${runningLaunchUrl}`);
  }
  await host?.disconnect();
}

/** 为另一个进程里的服务打开窗口，不随本进程结束。浏览器启动失败与没有浏览器同样处理 */
function openIndependentWindow({ browserPath, windowArguments }: WindowCommand): Promise<boolean> {
  return startIndependentProcess(browserPath, windowArguments).then(
    () => true,
    () => false,
  );
}

/** 数据库与窗口资料正在使用时删不掉，因此先让服务退出，再等窗口关闭 */
async function removeData(dataDir: string): Promise<void> {
  await stopRunningInstance(dataDir);
  await waitForAppWindowsToClose(dataDir);
  await removeLocalData(dataDir);
}

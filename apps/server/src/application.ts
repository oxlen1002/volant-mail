import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { PRODUCT_NAME } from '@volant/shared/brand';
import type { AppConfig } from './config/app-config.ts';
import { MAIL_POLICY } from './config/mail-policy.ts';
import { createContainer, type ServiceContainer } from './container.ts';
import { getWindowProfileDir, openAttachedWindow, resolveWindowCommand, type WindowCommand } from './desktop/app-window.ts';
import type { DesktopHost } from './desktop/desktop-host.ts';
import { DesktopPresence } from './desktop/desktop-presence.ts';
import { openInSystemBrowser } from './desktop/external-opener.ts';
import { WindowLifetime } from './desktop/window-lifetime.ts';
import { createHttpServer } from './http-server.ts';
import { EventStreamHub } from './middleware/event-stream-hub.ts';
import { LoopbackListener, PAGE_HOST } from './network/loopback-listener.ts';
import type { ApiServer } from './routes/api-server.ts';
import { loadMasterKey } from './security/master-key-store.ts';
import { withTimeout } from './utils/async-control.ts';
import { createLogger, type Logger } from './utils/logger.ts';

export interface ApplicationOptions {
  /** 启动本服务的桌面程序；直接用 Node.js 运行时没有 */
  host?: DesktopHost | null;
  /** 应用认为该退出时调用：窗口都已关闭且不留在后台，或用户在托盘菜单里选择了退出 */
  requestExit?: () => void;
}

/** 监听成功之前是配置的端口，之后更新为实际端口 */
interface ListeningState {
  port: number;
}

interface ApplicationParts {
  config: AppConfig;
  container: ServiceContainer;
  httpServer: ApiServer;
  listener: LoopbackListener;
  eventStreamHub: EventStreamHub;
  host: DesktopHost | null;
  launchToken: string;
  listening: ListeningState;
  requestExit: () => void;
}

/** 应用的启动与退出顺序。启动自下而上；退出时先把用户的操作与邮件发完，再逐层关闭 */
export class Application {
  readonly #parts: ApplicationParts;
  readonly #windowLifetime: WindowLifetime;
  readonly #presence: DesktopPresence | null;
  /** 没有桌面程序时，自己打开的窗口关闭即退出；从未打开过窗口的，用户还可能从浏览器再次进入 */
  #exitsWithWindow = false;
  /** 正在打开的窗口，不论由谁打开。出现之前再次要求打开的都等同一个结果，连续双击才不会打开两个 */
  #openingWindow: Promise<boolean> | null = null;
  #shutdown: Promise<void> | null = null;

  private constructor(parts: ApplicationParts) {
    this.#parts = parts;
    this.#windowLifetime = new WindowLifetime({ clients: parts.eventStreamHub, onAllClosed: () => this.#handleWindowsClosed() });
    const { container, host, requestExit } = parts;
    this.#presence = host && new DesktopPresence({ ...container, host, requestExit, showWindow: () => void this.openWindow() });
  }

  static async create(config: AppConfig, options: ApplicationOptions = {}): Promise<Application> {
    mkdirSync(config.dataDir, { recursive: true });
    const logger = createLogger(config);
    try {
      return await Application.#assemble(config, logger, options);
    } catch (error) {
      logger.fatal({ err: error }, '启动失败');
      throw error;
    }
  }

  static async #assemble(
    config: AppConfig,
    logger: Logger,
    { host = null, requestExit = () => undefined }: ApplicationOptions,
  ): Promise<Application> {
    const masterKey = await loadMasterKey({ dataDir: config.dataDir, keyStorage: config.keyStorage, logger });
    const listening: ListeningState = { port: config.port };
    const container = createContainer({ config, logger, masterKey, getPort: () => listening.port });
    const eventStreamHub = new EventStreamHub(container.events);
    const launchToken = randomBytes(32).toString('base64url');
    const httpServer = await createHttpServer({
      container,
      eventStreamHub,
      session: {
        launchToken,
        // 开发时服务会随代码改动频繁重启，固定会话可以避免每次都重新进入
        sessionToken: config.isDevelopment
          ? createHmac('sha256', masterKey.key).update('development-session').digest('base64url')
          : randomBytes(32).toString('base64url'),
        getListeningPort: () => listening.port,
        webDevServerPort: config.webDevServerPort,
      },
    });
    const listener = new LoopbackListener(httpServer);
    return new Application({ config, container, httpServer, listener, eventStreamHub, host, launchToken, listening, requestExit });
  }

  get container(): ServiceContainer {
    return this.#parts.container;
  }

  /** 首次访问必须经过这个地址换取会话 */
  get launchUrl(): string {
    const { config, launchToken, listening } = this.#parts;
    return `http://${PAGE_HOST}:${config.webDevServerPort ?? listening.port}/launch?token=${launchToken}`;
  }

  async start(): Promise<void> {
    await this.#listen();
    const { coordinator, deliveryService, draftService, logger } = this.container;
    logger.info({ port: this.#parts.listening.port }, `${PRODUCT_NAME} 已启动`);
    this.#greetHost();
    coordinator.startAll();
    deliveryService.resume();
    void draftService.removeOrphanedFiles();
  }

  /** 打开应用窗口，已经开着时唤到最前；返回 false 表示没有可用的浏览器内核，已改用默认浏览器 */
  openWindow(): Promise<boolean> {
    return this.#openingWindow ?? this.#trackOpening(this.#showOrFallBack());
  }

  /**
   * 用户重复启动时，由后来的进程为本实例唤起或打开窗口：它刚被用户双击，窗口才能出现在最前面。
   * 返回之后才能让它动手：正在打开的窗口要先等到出现，否则它看不见，会再打开一个。
   */
  async expectWindow(): Promise<void> {
    while (this.#openingWindow) {
      await this.#openingWindow;
    }
    const { host } = this.#parts;
    if (host?.isConnected) {
      void this.#trackOpening(this.#watchWindow(host));
    } else {
      this.#windowLifetime.expectWindow();
    }
  }

  shutdown(): Promise<void> {
    this.#shutdown ??= this.#performShutdown();
    return this.#shutdown;
  }

  /** 先告诉桌面程序已经就绪，它才会显示托盘图标；之后的提醒才有地方出现 */
  #greetHost(): void {
    const { config, host } = this.#parts;
    if (!host) {
      return;
    }
    host.send({ type: 'started', launchUrl: this.launchUrl, profileDirectory: getWindowProfileDir(config.dataDir), isResident: true });
    host.subscribe((report) => {
      if (report.type === 'windows-closed') {
        this.#windowLifetime.reportAllClosed();
      }
    });
    void host.whenDisconnected.then(() => this.#handleHostLost());
    this.#presence?.start();
  }

  #trackOpening(opening: Promise<boolean>): Promise<boolean> {
    this.#openingWindow = opening.finally(() => {
      this.#openingWindow = null;
    });
    return this.#openingWindow;
  }

  async #showOrFallBack(): Promise<boolean> {
    const command = resolveWindowCommand(this.launchUrl, this.#parts.config.dataDir);
    const isShown = command !== null && (await this.#showWindow(command));
    if (!isShown) {
      await this.#openInSystemBrowser();
    }
    return isShown;
  }

  async #watchWindow(host: DesktopHost): Promise<boolean> {
    this.#windowLifetime.reportOpening();
    const isShown = await host.watchWindow();
    if (!isShown) {
      // 后来的进程没能打开应用窗口，会改用默认浏览器，此时只能看界面有没有连上来
      this.#windowLifetime.expectWindow();
    }
    return isShown;
  }

  async #showWindow(command: WindowCommand): Promise<boolean> {
    const { host } = this.#parts;
    if (host?.isConnected) {
      this.#windowLifetime.reportOpening();
      return host.showWindow(command);
    }
    try {
      this.#windowLifetime.watchProcess(await openAttachedWindow(command));
      this.#exitsWithWindow = true;
      return true;
    } catch (error) {
      this.container.logger.error({ err: error }, '应用窗口打开失败，改用系统浏览器');
      return false;
    }
  }

  /** 没有图形界面的系统上会失败。服务本身不受影响，用户仍可手动打开终端里的地址 */
  async #openInSystemBrowser(): Promise<void> {
    try {
      await openInSystemBrowser(this.launchUrl);
    } catch (error) {
      this.container.logger.error({ err: error }, '系统浏览器打开失败');
    }
  }

  #handleWindowsClosed(): void {
    if (this.#shutdown) {
      return;
    }
    if (this.#presence?.staysInBackground) {
      this.#presence.explainBackground();
    } else if (this.#presence || this.#exitsWithWindow) {
      this.#parts.requestExit();
    }
  }

  /** 桌面程序意外消失后托盘图标也没有了：窗口还开着就用到关闭为止，否则没有留下来的意义 */
  #handleHostLost(): void {
    if (this.#windowLifetime.isOpen) {
      this.#windowLifetime.expectWindow();
    } else {
      this.#parts.requestExit();
    }
  }

  async #performShutdown(): Promise<void> {
    const { coordinator, database, deliveryService, logger, operationService } = this.container;
    this.#presence?.stop();
    // 界面关闭时会补存没写完的信，因此先关窗口，服务随后才停
    await this.#parts.host?.closeWindows();
    try {
      await withTimeout(
        this.#flushPendingWork(),
        MAIL_POLICY.delivery.shutdownFlushTimeoutMs,
        () => new Error('仍有操作没有完成'),
      );
    } catch (error) {
      logger.warn({ err: error }, '退出时部分操作未同步，下次启动会继续');
    }
    operationService.stop();
    deliveryService.stop();
    await coordinator.stopAll();
    await this.#parts.httpServer.close();
    database.close();
    logger.info(`${PRODUCT_NAME} 已退出`);
    logger.flush();
  }

  /** “已发送”副本由投递过程产生，因此必须在投递完成之后再等待 */
  async #flushPendingWork(): Promise<void> {
    const { deliveryService, operationService, sentArchive } = this.container;
    await Promise.all([operationService.flush(), deliveryService.flush()]);
    await sentArchive.flush();
  }

  async #listen(): Promise<void> {
    const { config, listener, listening } = this.#parts;
    listening.port = await listener.listen(config.port);
    if (config.port !== 0 && listening.port !== config.port) {
      this.container.logger.warn({ port: config.port }, '默认端口不可用，已改用系统分配的端口');
    }
  }
}

import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { PRODUCT_NAME } from '@volant/shared/brand';
import type { AppConfig } from './config/app-config.ts';
import { MAIL_POLICY } from './config/mail-policy.ts';
import { createContainer, type ServiceContainer } from './container.ts';
import { openAppWindow } from './desktop/app-window.ts';
import { openInSystemBrowser } from './desktop/external-opener.ts';
import { WindowLifetime } from './desktop/window-lifetime.ts';
import { createHttpServer } from './http-server.ts';
import { EventStreamHub } from './middleware/event-stream-hub.ts';
import type { ApiServer } from './routes/api-server.ts';
import { loadMasterKey } from './security/master-key-store.ts';
import { withTimeout } from './utils/async-control.ts';
import { createLogger, type Logger } from './utils/logger.ts';

const UNAVAILABLE_PORT_CODES = new Set(['EADDRINUSE', 'EACCES']);

/** 监听成功之前是配置的端口，之后更新为实际端口 */
interface ListeningState {
  port: number;
}

interface ApplicationParts {
  config: AppConfig;
  container: ServiceContainer;
  httpServer: ApiServer;
  eventStreamHub: EventStreamHub;
  launchToken: string;
  listening: ListeningState;
}

/** 应用的启动与退出顺序。启动自下而上；退出时先把用户的操作与邮件发完，再逐层关闭 */
export class Application {
  readonly #parts: ApplicationParts;
  #windowLifetime: WindowLifetime | null = null;
  #shutdown: Promise<void> | null = null;

  private constructor(parts: ApplicationParts) {
    this.#parts = parts;
  }

  static async create(config: AppConfig): Promise<Application> {
    mkdirSync(config.dataDir, { recursive: true });
    const logger = createLogger(config);
    try {
      return await Application.#assemble(config, logger);
    } catch (error) {
      logger.fatal({ err: error }, '启动失败');
      throw error;
    }
  }

  static async #assemble(config: AppConfig, logger: Logger): Promise<Application> {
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
    return new Application({ config, container, httpServer, eventStreamHub, launchToken, listening });
  }

  get container(): ServiceContainer {
    return this.#parts.container;
  }

  /** 首次访问必须经过这个地址换取会话 */
  get launchUrl(): string {
    const { config, launchToken, listening } = this.#parts;
    return `http://${config.host}:${config.webDevServerPort ?? listening.port}/launch?token=${launchToken}`;
  }

  async start(): Promise<void> {
    await this.#listen();
    const { coordinator, deliveryService, draftService, logger } = this.container;
    logger.info({ port: this.#parts.listening.port }, `${PRODUCT_NAME}已启动`);
    coordinator.startAll();
    deliveryService.resume();
    void draftService.removeOrphanedFiles();
  }

  /** 打开应用窗口；返回 false 表示没有可用的浏览器内核，已改用默认浏览器 */
  async openWindow(onAllClosed: () => void): Promise<boolean> {
    const { config, eventStreamHub } = this.#parts;
    const appWindow = openAppWindow(this.launchUrl, config.dataDir);
    if (!appWindow) {
      await this.#openInSystemBrowser();
      return false;
    }
    appWindow.once('error', (error) => {
      this.container.logger.error({ err: error }, '应用窗口打开失败，改用系统浏览器');
      void this.#openInSystemBrowser();
    });
    this.#windowLifetime = new WindowLifetime({ clients: eventStreamHub, onAllClosed });
    this.#windowLifetime.watchProcess(appWindow);
    return true;
  }

  /** 用户重复启动时，由后来的进程为本实例打开新窗口：它刚被用户双击，新窗口才能出现在最前面 */
  expectWindow(): void {
    this.#windowLifetime?.expectWindow();
  }

  /** 没有图形界面的系统上会失败。服务本身不受影响，用户仍可手动打开终端里的地址 */
  async #openInSystemBrowser(): Promise<void> {
    try {
      await openInSystemBrowser(this.launchUrl);
    } catch (error) {
      this.container.logger.error({ err: error }, '系统浏览器打开失败');
    }
  }

  shutdown(): Promise<void> {
    this.#shutdown ??= this.#performShutdown();
    return this.#shutdown;
  }

  async #performShutdown(): Promise<void> {
    const { coordinator, database, deliveryService, logger, operationService } = this.container;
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
    logger.info(`${PRODUCT_NAME}已退出`);
    logger.flush();
  }

  /** “已发送”副本由投递过程产生，因此必须在投递完成之后再等待 */
  async #flushPendingWork(): Promise<void> {
    const { deliveryService, operationService, sentArchive } = this.container;
    await Promise.all([operationService.flush(), deliveryService.flush()]);
    await sentArchive.flush();
  }

  /** 默认端口被其他程序占用，或被系统保留（常见于启用了 Hyper-V 的电脑）时，改用系统分配的端口 */
  async #listen(): Promise<void> {
    const { config, httpServer, listening } = this.#parts;
    try {
      await httpServer.listen({ host: config.host, port: config.port });
    } catch (error) {
      if (!UNAVAILABLE_PORT_CODES.has((error as NodeJS.ErrnoException).code ?? '')) {
        throw error;
      }
      this.container.logger.warn({ port: config.port }, '默认端口不可用，改用系统分配的端口');
      await httpServer.listen({ host: config.host, port: 0 });
    }
    listening.port = (httpServer.server.address() as AddressInfo).port;
  }
}

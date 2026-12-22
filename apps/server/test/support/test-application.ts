import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { MailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, CreateAccountBody, ServerEvent } from '@volant/shared/contracts';
import { Application } from '../../src/application.ts';
import { type AppConfig, loadAppConfig } from '../../src/config/app-config.ts';
import type { ServiceContainer } from '../../src/container.ts';
import { ApiClient, buildAccountRequest } from './api-client.ts';

type EventOfType<TType extends ServerEvent['type']> = Extract<ServerEvent, { type: TType }>;

/** 与测试跑在同一进程里的应用，可以直接观察服务端事件与内部服务 */
export class TestApplication extends ApiClient {
  readonly application: Application;
  readonly dataDir: string;
  readonly events: ServerEvent[] = [];
  readonly #eventWaiters = new Set<() => void>();

  constructor(application: Application, dataDir: string) {
    super();
    this.application = application;
    this.dataDir = dataDir;
    application.container.events.subscribe((event) => {
      this.events.push(event);
      for (const notify of this.#eventWaiters) {
        notify();
      }
    });
  }

  get container(): ServiceContainer {
    return this.application.container;
  }

  override signIn(launchUrl = this.application.launchUrl): Promise<void> {
    return super.signIn(launchUrl);
  }

  /** 已经发生过的事件同样算数，避免测试与后台任务赛跑 */
  waitForEvent<TType extends ServerEvent['type']>(
    type: TType,
    matches: (event: EventOfType<TType>) => boolean = () => true,
    options: { since?: number; timeoutMs?: number } = {},
  ): Promise<EventOfType<TType>> {
    const { since = 0, timeoutMs = 15_000 } = options;
    return this.waitFor(
      () =>
        this.events
          .slice(since)
          .find((event): event is EventOfType<TType> => event.type === type && matches(event as EventOfType<TType>)),
      `事件 ${type}`,
      timeoutMs,
    );
  }

  protected override waitForActivity(maxWaitMs: number): Promise<void> {
    return new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        this.#eventWaiters.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, maxWaitMs);
      this.#eventWaiters.add(finish);
    });
  }

  protected override describeRecentActivity(): string {
    const recentEvents = this.events.slice(-8).map((event) => JSON.stringify(event).slice(0, 300));
    return `\n最近事件：\n${recentEvents.join('\n')}`;
  }

  async stop(): Promise<void> {
    await this.application.shutdown();
    await rm(this.dataDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

interface TestApplicationOptions {
  configOverrides?: Partial<AppConfig>;
  /** 沿用上一次运行留下的数据，用来验证重启后的恢复 */
  dataDir?: string;
}

export async function startTestApplication(options: TestApplicationOptions = {}): Promise<TestApplication> {
  const dataDir = options.dataDir ?? (await mkdtemp(path.join(tmpdir(), 'volant-test-')));
  const defaultConfig = loadAppConfig(
    {
      VOLANT_DATA_DIR: dataDir,
      VOLANT_PORT: '0',
      // 绝不触碰开发者自己的系统钥匙串
      VOLANT_KEY_STORAGE: 'local-file',
      VOLANT_LOG_LEVEL: process.env.VOLANT_LOG_LEVEL ?? 'silent',
    },
    ['--no-window'],
  );
  // 沙盒在投递的同时就完成存档，不需要像真实服务商那样等待数秒
  const config: AppConfig = { ...defaultConfig, sentCopyCheckDelaysMs: [20, 60], ...options.configOverrides };
  const testApplication = new TestApplication(await Application.create(config), dataDir);
  await testApplication.application.start();
  await testApplication.signIn();
  return testApplication;
}

/** 接入沙盒账户并等到首轮同步完成 */
export async function connectAccount(
  testApplication: TestApplication,
  sandbox: MailSandbox,
  user: { email: string; password: string; displayName: string },
  overrides: Partial<CreateAccountBody> = {},
): Promise<AccountDto> {
  const account = await testApplication.request<AccountDto>('/api/accounts', {
    method: 'POST',
    body: buildAccountRequest(sandbox, user, overrides),
  });
  await testApplication.waitForEvent(
    'account.updated',
    (event) => event.account.id === account.id && event.account.status === 'online',
  );
  return account;
}

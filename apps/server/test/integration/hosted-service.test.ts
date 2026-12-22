import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Preferences, SystemInfoDto } from '@volant/shared/contracts';
import { acquireInstanceLock } from '../../src/desktop/instance-lock.ts';
import { ApiClient } from '../support/api-client.ts';
import { type HostedService, prepareHostedEnvironment, runMaintenanceCommand, startHostedService } from '../support/hosted-service.ts';

/** 关窗之后，服务要过这么久才能确定它会留在后台 */
const SETTLE_MS = 1_000;

/** 打包后的真实运行方式：桌面程序启动服务，双方经标准输入输出通信。窗口、托盘由替身代劳 */
describe('由桌面程序启动的服务', { skip: process.platform === 'win32' ? false : '桌面程序只在 Windows 上提供' }, () => {
  let homeDir: string;
  let environment: NodeJS.ProcessEnv;
  let browserPath: string;
  let services: HostedService[];

  beforeEach(async () => {
    homeDir = await mkdtemp(path.join(tmpdir(), 'volant-hosted-'));
    ({ environment, browserPath } = await prepareHostedEnvironment(homeDir));
    services = [];
  });

  afterEach(async () => {
    for (const service of services) {
      service.process.kill();
    }
    await rm(homeDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  function start(...commandArguments: string[]): HostedService {
    const service = startHostedService(environment, commandArguments);
    services.push(service);
    return service;
  }

  async function signIn(service: HostedService): Promise<ApiClient> {
    const client = new ApiClient();
    await client.signIn((await service.standIn.waitFor('started')).launchUrl);
    return client;
  }

  function isRunning(service: HostedService): boolean {
    return service.process.exitCode === null;
  }

  it('先报告就绪，再打开窗口；地址使用 localhost，窗口的位置才能记住', async () => {
    const { standIn } = start();
    const { arguments: windowArguments, ...showWindow } = await standIn.waitFor('show-window');
    const [started] = standIn.instructions;
    assert.ok(started?.type === 'started');
    assert.equal(started.isResident, true);
    assert.equal(started.profileDirectory, path.join(homeDir, 'mail-data', 'window-profile'));
    assert.equal(new URL(started.launchUrl).hostname, 'localhost');
    assert.deepEqual(showWindow, { type: 'show-window', browserPath });
    assert.equal(windowArguments[0], `--app=${started.launchUrl}`);
  });

  it('关闭窗口后留在后台，界面里能看到这项设置可用；从托盘可以再次打开', async () => {
    const service = start();
    const client = await signIn(service);
    assert.equal((await client.request<SystemInfoDto>('/api/system/info')).hasDesktopHost, true);
    await service.standIn.waitFor('show-window');
    service.standIn.report({ type: 'windows-closed' });
    assert.match((await service.standIn.waitFor('notify')).title, /仍在后台收信/);
    assert.equal(isRunning(service), true);

    service.standIn.report({ type: 'open', messageId: null });
    await client.waitFor(() => service.standIn.list('show-window').length === 2, '再次打开窗口');
  });

  it('关掉后台收信之后，关闭窗口即退出', async () => {
    const service = start();
    const client = await signIn(service);
    await client.request<Preferences>('/api/preferences', { method: 'PATCH', body: { runsInBackground: false } });
    await service.standIn.waitFor('show-window');
    service.standIn.report({ type: 'windows-closed' });
    assert.deepEqual(await service.exited, [0, null]);
  });

  it('再次启动时由后来的进程唤起窗口，随即结束；正在运行的服务同时留意窗口', async () => {
    const primary = start();
    const { launchUrl } = await primary.standIn.waitFor('started');
    const latecomer = start();
    const started = await latecomer.standIn.waitFor('started');
    assert.deepEqual([started.isResident, started.launchUrl], [false, launchUrl]);
    await latecomer.standIn.waitFor('show-window');
    assert.deepEqual(await latecomer.exited, [0, null]);
    await primary.standIn.waitFor('watch-window');
    assert.equal(isRunning(primary), true);
  });

  it('窗口还没出现时又双击一次、又点了托盘图标：等它出现后唤起，不会打开第二个', async () => {
    const primary = start();
    primary.standIn.showsWindowsPromptly = false;
    await primary.standIn.waitFor('show-window');
    primary.standIn.report({ type: 'open', messageId: null });
    const latecomer = start();
    await delay(2 * SETTLE_MS);
    assert.deepEqual(latecomer.standIn.instructions, []);
    assert.deepEqual(primary.standIn.list('watch-window'), []);

    primary.standIn.report({ type: 'window-shown', isShown: true });
    await latecomer.standIn.waitFor('show-window');
    await primary.standIn.waitFor('watch-window');
    assert.equal(primary.standIn.list('show-window').length, 1);
  });

  it('开机时只在后台启动，不打开窗口', async () => {
    const service = start('--no-window');
    await service.standIn.waitFor('set-login-item');
    await delay(SETTLE_MS);
    assert.deepEqual(service.standIn.list('show-window'), []);
    assert.equal(isRunning(service), true);
  });

  it('安装包请它退出时，先关闭窗口再退出', async () => {
    const service = start();
    await service.standIn.waitFor('show-window');
    await runMaintenanceCommand(environment, '--quit');
    assert.deepEqual(await service.exited, [0, null]);
    assert.equal(service.standIn.list('close-windows').length, 1);
  });

  it('桌面程序意外消失且没有窗口时，服务不会独自留下', async () => {
    const service = start('--no-window');
    await service.standIn.waitFor('set-login-item');
    service.standIn.leave();
    assert.deepEqual(await service.exited, [0, null]);
  });

  it('更早的版本还在运行时请它退出，由新版接手', async () => {
    const healthServer = createServer((_request, response) => response.end(JSON.stringify({ code: 'OK', data: { application: 'volant-mail' } })));
    await new Promise<void>((resolve) => healthServer.listen(0, '127.0.0.1', resolve));
    const earlierUrl = `http://127.0.0.1:${(healthServer.address() as AddressInfo).port}/launch?token=earlier`;
    let hasExited = false;
    const earlierInstance = await acquireInstanceLock(environment.VOLANT_DATA_DIR ?? '', {
      waitForLaunchUrl: () => Promise.resolve(earlierUrl),
      exit: () => {
        hasExited = true;
        assert.ok(earlierInstance.isPrimary);
        void earlierInstance.release();
      },
    });
    try {
      const { isResident, launchUrl } = await start().standIn.waitFor('started');
      assert.equal(hasExited, true);
      assert.equal(isResident, true);
      assert.notEqual(launchUrl, earlierUrl);
    } finally {
      healthServer.close();
    }
  });
});

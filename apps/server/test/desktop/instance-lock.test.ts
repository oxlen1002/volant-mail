import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireInstanceLock, type InstanceRequestHandlers, stopRunningInstance } from '../../src/desktop/instance-lock.ts';
import { openInSystemBrowser } from '../../src/desktop/external-opener.ts';

/** 只关心其中一种请求时，另一种不应该发生 */
function createHandlers(handlers: Partial<InstanceRequestHandlers> = {}): InstanceRequestHandlers {
  return {
    waitForLaunchUrl: () => Promise.reject(new Error('不应索取入口地址')),
    exit: () => assert.fail('不应请求退出'),
    ...handlers,
  };
}

describe('单实例锁', () => {
  it('第二个实例拿到第一个实例的入口地址；对方仍在启动时会等待', async () => {
    const dataDir = `C:/volant/${randomUUID()}`;
    const launchUrl = Promise.withResolvers<string>();
    const first = await acquireInstanceLock(dataDir, createHandlers({ waitForLaunchUrl: () => launchUrl.promise }));
    assert.equal(first.isPrimary, true);

    const secondAttempt = acquireInstanceLock(dataDir.toUpperCase(), createHandlers());
    setTimeout(() => launchUrl.resolve('http://127.0.0.1:1234/launch?token=abc'), 30);
    assert.deepEqual(await secondAttempt, { isPrimary: false, launchUrl: 'http://127.0.0.1:1234/launch?token=abc' });

    if (first.isPrimary) {
      await first.release();
    }
    const reopened = await acquireInstanceLock(dataDir, createHandlers({ waitForLaunchUrl: () => launchUrl.promise }));
    assert.equal(reopened.isPrimary, true);
    if (reopened.isPrimary) {
      await reopened.release();
    }
  });

  it('对方正在退出时，等锁释放后由自己接手', async () => {
    const dataDir = `C:/volant/${randomUUID()}`;
    const exiting = await acquireInstanceLock(dataDir, createHandlers({ waitForLaunchUrl: () => new Promise<string>(() => undefined) }));
    const successor = acquireInstanceLock(dataDir, createHandlers());
    await delay(80);
    assert.ok(exiting.isPrimary);
    await exiting.release();
    const lock = await successor;
    assert.ok(lock.isPrimary);
    await lock.release();
  });

  it('数据目录不同的实例互不影响', async () => {
    const locks = await Promise.all(
      [randomUUID(), randomUUID()].map((name) => acquireInstanceLock(`C:/volant/${name}`, createHandlers())),
    );
    assert.deepEqual(locks.map((lock) => lock.isPrimary), [true, true]);
    await Promise.all(locks.map((lock) => (lock.isPrimary ? lock.release() : undefined)));
  });
});

describe('请正在运行的实例退出', () => {
  it('等对方释放运行锁之后才返回', async () => {
    const dataDir = `C:/volant/${randomUUID()}`;
    const exitRequested = Promise.withResolvers<void>();
    const running = await acquireInstanceLock(dataDir, createHandlers({ exit: exitRequested.resolve }));
    assert.ok(running.isPrimary);

    let isStopped = false;
    const stopping = stopRunningInstance(dataDir).then(() => (isStopped = true));
    await exitRequested.promise;
    await delay(80);
    assert.equal(isStopped, false, '对方还在把邮件发完，不能提前返回');
    await running.release();
    await stopping;

    const successor = await acquireInstanceLock(dataDir, createHandlers());
    assert.ok(successor.isPrimary);
    await successor.release();
  });

  it('没有实例在运行时立即返回', async () => {
    await stopRunningInstance(`C:/volant/${randomUUID()}`);
  });
});

describe('外部链接', () => {
  it('只放行网页协议，本地程序与脚本地址一律拒绝', () => {
    for (const url of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-settings:privacy', 'calc.exe', '']) {
      assert.throws(() => openInSystemBrowser(url), /只能打开网页链接/, url);
    }
  });
});

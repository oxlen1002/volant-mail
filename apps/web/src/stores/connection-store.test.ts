import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { DEFAULT_PREFERENCES } from '@volant/shared/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { useConnectionStore } from './connection-store.ts';
import { ServiceStub } from './testing/service-stub.ts';

describe('与后台的连接', () => {
  let service: ServiceStub;

  beforeEach(() => {
    service = new ServiceStub()
      .handle('GET /accounts', () => [])
      .handle('GET /folders', () => [])
      .handle('GET /drafts', () => [])
      .handle('GET /preferences', () => DEFAULT_PREFERENCES)
      .handle('GET /ai/settings', () => ({ activeServiceId: null, connections: [] }))
      .handle('GET /system/info', () => ({ hasDesktopHost: false }));
    setActivePinia(createPinia());
  });

  afterEach(() => mock.restoreAll());

  it('启动时没加载成功就说明原因，重试成功后进入界面', async () => {
    service.handle('GET /folders', () => {
      throw new Error('数据库正忙');
    });
    const connection = useConnectionStore();
    await connection.bootstrap();
    assert.equal(connection.isReady, false);
    assert.equal(connection.bootstrapFailure?.detail, '数据库正忙');

    service.handle('GET /folders', () => []);
    await connection.bootstrap();
    assert.equal(connection.isReady, true);
    assert.equal(connection.bootstrapFailure, null);
  });

  it('会话失效的窗口要等数据真正拉取成功才恢复', async () => {
    const connection = useConnectionStore();
    await connection.bootstrap();
    connection.isSessionExpired = true;
    service.handle('GET /accounts', () => {
      throw new Error('需要重新进入');
    });
    await assert.rejects(connection.resynchronize());
    assert.equal(await connection.verifySession(), false);
    assert.equal(connection.isSessionExpired, true);

    service.handle('GET /accounts', () => []);
    await connection.resynchronize();
    assert.equal(connection.isSessionExpired, false);
    assert.equal(await connection.verifySession(), true);
  });
});

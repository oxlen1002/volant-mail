import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { AiConnectionDto, AiSettingsDto, SaveAiConnectionBody } from '@volant/shared/contracts';
import { createPinia, setActivePinia } from 'pinia';
import { useAiStore } from './ai-store.ts';
import { ServiceStub } from './testing/service-stub.ts';

const CONNECTION: AiConnectionDto = { serviceId: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', useProxy: false, hasKey: true };
const CONNECTED: AiSettingsDto = { activeServiceId: 'deepseek', connections: [CONNECTION] };
const BODY: SaveAiConnectionBody = { apiKey: 'sk-placeholder', baseUrl: CONNECTION.baseUrl, model: null, useProxy: false };

describe('AI 服务连接', () => {
  beforeEach(() => {
    new ServiceStub().handle('GET /ai/settings', () => CONNECTED).handle('PUT /ai/connections/:serviceId', () => CONNECTED);
    setActivePinia(createPinia());
  });
  afterEach(() => mock.restoreAll());

  it('还没有连接时先引导连接，成功后接着做原本的事', async () => {
    const ai = useAiStore();
    const task = mock.fn();
    ai.runWithService(task);
    assert.equal(task.mock.callCount(), 0);
    assert.notEqual(ai.setupRequest, null);

    await ai.saveConnection('deepseek', BODY);
    ai.completeSetup();
    assert.equal(ai.setupRequest, null);
    assert.equal(task.mock.callCount(), 1);
  });

  it('放弃连接后，不会在下次连接时突然执行', async () => {
    const ai = useAiStore();
    const task = mock.fn();
    ai.runWithService(task);
    ai.closeSetup();
    ai.openSetup();
    ai.completeSetup();
    assert.equal(task.mock.callCount(), 0);
  });

  it('已经连接时直接执行', async () => {
    const ai = useAiStore();
    await ai.load();
    const task = mock.fn();
    ai.runWithService(task);
    assert.equal(task.mock.callCount(), 1);
    assert.equal(ai.activeConnection?.model, 'deepseek-flash');
  });
});

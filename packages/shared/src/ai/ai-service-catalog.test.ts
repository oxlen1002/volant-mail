import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AI_SERVICE_CATALOG, AI_SERVICE_IDS, normalizeAiBaseUrl } from './ai-service-catalog.ts';

describe('AI 服务目录', () => {
  it('每个编号都有且只有一项定义', () => {
    assert.deepEqual(AI_SERVICE_CATALOG.map(({ id }) => id), [...AI_SERVICE_IDS]);
  });

  it('内置地址都符合自己的安全规则', () => {
    for (const { id, baseUrl, region } of AI_SERVICE_CATALOG.filter((service) => service.baseUrl)) {
      assert.equal(normalizeAiBaseUrl(baseUrl), baseUrl, id);
      assert.equal(baseUrl.startsWith('https://'), region !== 'local', id);
    }
  });

  it('统一地址写法，去掉误粘贴的接口路径', () => {
    assert.equal(normalizeAiBaseUrl(' https://relay.example.com/v1/ '), 'https://relay.example.com/v1');
    assert.equal(normalizeAiBaseUrl('https://relay.example.com/v1/chat/completions'), 'https://relay.example.com/v1');
    assert.equal(normalizeAiBaseUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
  });

  it('拒绝明文公网地址与夹带凭据的地址', () => {
    for (const url of ['http://relay.example.com/v1', 'ftp://relay.example.com', 'https://user:key@relay.example.com', 'https://relay.example.com/v1?key=1', '随便写的']) {
      assert.equal(normalizeAiBaseUrl(url), null, url);
    }
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PROVIDER_CATALOG } from '@volant/shared/providers';
import { matchProviders } from './provider-search.ts';

describe('matchProviders', () => {
  it('没有输入时按分类列出：全部 14、个人 9、企业 5', () => {
    assert.equal(matchProviders('', 'all').size, PROVIDER_CATALOG.length);
    assert.deepEqual([matchProviders('', 'all').size, matchProviders('', 'personal').size, matchProviders('', 'business').size], [14, 9, 5]);
  });

  it('支持名称、别名与域名', () => {
    assert.deepEqual([...matchProviders('谷歌', 'all')], ['gmail']);
    assert.deepEqual([...matchProviders('foxmail.com', 'all')], ['qq']);
    assert.ok(matchProviders('微软', 'all').has('outlook'));
    assert.ok(matchProviders('钉钉', 'all').has('aliyun-qiye'));
  });

  it('输入邮箱地址时只看域名', () => {
    assert.deepEqual([...matchProviders('gmail.fan@163.com', 'all')], ['netease-163']);
  });

  it('搜索不会越过当前分类', () => {
    assert.equal(matchProviders('gmail', 'business').size, 0);
  });
});

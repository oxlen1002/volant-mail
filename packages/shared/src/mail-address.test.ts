import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findClaimedAddress, getDisplayName, getShortName } from './mail-address.ts';

describe('findClaimedAddress', () => {
  it('显示名称里写着别的邮箱时返回该地址', () => {
    assert.equal(findClaimedAddress({ name: '客服 service@bank.example', address: 'x@phish.example' }), 'service@bank.example');
  });

  it('名称与真实地址一致或只是普通名字时不提示', () => {
    assert.equal(findClaimedAddress({ name: 'A@Example.com', address: 'a@example.com' }), null);
    assert.equal(findClaimedAddress({ name: '张三', address: 'zhang@example.com' }), null);
  });
});

describe('称呼', () => {
  const impostor = { name: '客服 service@bank.example', address: 'x@phish.example' };

  it('没有名字时使用地址，短称呼只取 @ 之前的部分', () => {
    assert.equal(getDisplayName({ name: ' ', address: 'a@example.com' }), 'a@example.com');
    assert.equal(getShortName({ name: ' ', address: 'a@example.com' }), 'a');
  });

  it('名字里冒写别人的地址时，一律显示完整的真实地址', () => {
    assert.equal(getDisplayName(impostor), 'x@phish.example');
    assert.equal(getShortName(impostor), 'x@phish.example');
  });
});

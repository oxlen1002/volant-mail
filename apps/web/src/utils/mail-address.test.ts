import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findClaimedAddress, getDisplayName, getShortName, parseAddressList } from './mail-address.ts';

describe('parseAddressList', () => {
  it('识别中英文分隔符与带名字的写法', () => {
    assert.deepEqual(parseAddressList('张三 <zhang@example.com>；li@example.com，"王, 五" <wang@example.com>'), [
      { name: '张三', address: 'zhang@example.com' },
      { name: '', address: 'li@example.com' },
      { name: '王, 五', address: 'wang@example.com' },
    ]);
  });

  it('拆分用空格或换行隔开的多个地址', () => {
    assert.deepEqual(
      parseAddressList('a@example.com b@example.com\nc@example.com').map(({ address }) => address),
      ['a@example.com', 'b@example.com', 'c@example.com'],
    );
  });

  it('无法识别的内容原样保留，由界面提示修改', () => {
    assert.deepEqual(parseAddressList('张三'), [{ name: '', address: '张三' }]);
    assert.deepEqual(parseAddressList(' ; , '), []);
  });
});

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

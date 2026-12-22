import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseAddressList } from './mail-address.ts';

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

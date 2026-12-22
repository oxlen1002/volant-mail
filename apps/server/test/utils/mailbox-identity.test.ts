import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isSameMailbox } from '../../src/utils/mailbox-identity.ts';

describe('判断两个写法是否为同一个邮箱', () => {
  it('不区分大小写', () => {
    assert.ok(isSameMailbox('Lin@Outlook.com', 'lin@outlook.com '));
  });

  it('Gmail 忽略点号与加号后缀，googlemail.com 与 gmail.com 等价', () => {
    assert.ok(isSameMailbox('lin.zhou@gmail.com', 'linzhou+news@googlemail.com'));
    assert.ok(!isSameMailbox('lin.zhou@gmail.com', 'lin.zhe@gmail.com'));
  });

  it('其他服务商的点号有意义，不能混为一谈', () => {
    assert.ok(!isSameMailbox('lin.zhou@yunshan.example', 'linzhou@yunshan.example'));
  });
});

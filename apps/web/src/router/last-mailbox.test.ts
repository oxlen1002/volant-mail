import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { recallMailbox, rememberMailbox } from './last-mailbox.ts';

describe('记住正在看的列表', () => {
  beforeEach(() => {
    const entries = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => entries.set(key, value),
      },
    });
  });

  it('第一次使用时没有记录', () => {
    assert.equal(recallMailbox(), null);
  });

  it('记住最近看的列表，包括只看某个邮箱的情况', () => {
    rememberMailbox({ name: 'folder', fullPath: '/mail/folder/12' });
    assert.equal(recallMailbox(), '/mail/folder/12');
    rememberMailbox({ name: 'mail', fullPath: '/mail/unread?account=work' });
    assert.equal(recallMailbox(), '/mail/unread?account=work');
  });

  it('去过设置或添加邮箱之后，仍然回到之前的列表', () => {
    rememberMailbox({ name: 'mail', fullPath: '/mail/starred' });
    rememberMailbox({ name: 'settings', fullPath: '/settings/general' });
    rememberMailbox({ name: 'setup', fullPath: '/setup' });
    assert.equal(recallMailbox(), '/mail/starred');
  });
});

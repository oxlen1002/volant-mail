import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AccountDto, AccountStatus, FolderDto, FolderRole } from '@volant/shared/contracts';
import { describeTrayStatus } from '../../src/desktop/tray-status.ts';

function createAccounts(...statuses: AccountStatus[]): AccountDto[] {
  return statuses.map((status, index) => ({ id: String(index), status }) as AccountDto);
}

function createFolder(role: FolderRole | null, unreadCount: number): FolderDto {
  return { role, unreadCount } as FolderDto;
}

describe('托盘图标的状态', () => {
  it('只统计收件箱里的未读邮件，跨账户相加', () => {
    const folders = [createFolder('inbox', 3), createFolder('inbox', 2), createFolder('junk', 40), createFolder(null, 5)];
    assert.deepEqual(describeTrayStatus(createAccounts('online', 'syncing'), folders), { unreadCount: 5, statusText: '5 封未读' });
  });

  it('没有未读或没有邮箱时各有说明', () => {
    assert.deepEqual(describeTrayStatus(createAccounts('online'), [createFolder('inbox', 0)]), { unreadCount: 0, statusText: '没有未读邮件' });
    assert.deepEqual(describeTrayStatus([], []), { unreadCount: 0, statusText: '还没有添加邮箱' });
  });

  it('全部连不上时说明正在重试，只有部分连不上时不打扰', () => {
    assert.equal(describeTrayStatus(createAccounts('offline', 'offline'), []).statusText, '没有未读邮件\n连不上邮件服务器，正在重试');
    assert.equal(describeTrayStatus(createAccounts('offline', 'online'), []).statusText, '没有未读邮件');
  });

  it('有邮箱需要重新登录时优先提示', () => {
    const accounts = createAccounts('auth-required', 'offline', 'auth-required');
    assert.equal(describeTrayStatus(accounts, [createFolder('inbox', 1)]).statusText, '1 封未读\n2 个邮箱需要重新登录');
  });
});

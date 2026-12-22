import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatListTime, formatRelativeTime, getDateGroup } from './date-format.ts';

/** 2026-12-22 是星期二 */
const NOW = new Date(2026, 11, 22, 15, 30).getTime();
const at = (year: number, month: number, day: number, hour = 9, minute = 5): number => new Date(year, month - 1, day, hour, minute).getTime();

describe('getDateGroup', () => {
  it('按日历日而不是 24 小时划分今天与昨天', () => {
    assert.equal(getDateGroup(at(2026, 12, 22, 0, 1), NOW).label, '今天');
    assert.equal(getDateGroup(at(2026, 12, 21, 23, 59), NOW).label, '昨天');
  });

  it('本周从星期一开始，再往前是上周', () => {
    const friday = new Date(2026, 11, 25, 10).getTime();
    assert.equal(getDateGroup(at(2026, 12, 21), friday).label, '本周');
    assert.equal(getDateGroup(at(2026, 12, 20), friday).label, '上周');
    assert.equal(getDateGroup(at(2026, 12, 14), friday).label, '上周');
    assert.equal(getDateGroup(at(2026, 12, 13), friday).label, '12月');
  });

  it('更早的邮件按月分组，跨年时带上年份', () => {
    assert.deepEqual(getDateGroup(at(2026, 11, 3), NOW), { key: '2026-11', label: '11月' });
    assert.deepEqual(getDateGroup(at(2025, 11, 3), NOW), { key: '2025-11', label: '2025年11月' });
  });

  it('时钟误差导致的未来时间归入今天', () => {
    assert.equal(getDateGroup(at(2026, 12, 23), NOW).label, '今天');
  });
});

describe('formatListTime', () => {
  it('越近越精确', () => {
    assert.equal(formatListTime(at(2026, 12, 22), NOW), '09:05');
    assert.equal(formatListTime(at(2026, 12, 21), NOW), '09:05');
    assert.equal(formatListTime(at(2026, 12, 18), NOW), '周五');
    assert.equal(formatListTime(at(2026, 12, 2), NOW), '12/2');
    assert.equal(formatListTime(at(2025, 12, 2), NOW), '2025/12/2');
  });
});

describe('formatRelativeTime', () => {
  it('一天以内使用相对时间', () => {
    assert.equal(formatRelativeTime(NOW - 20_000, NOW), '刚刚');
    assert.equal(formatRelativeTime(NOW - 5 * 60_000, NOW), '5 分钟前');
    assert.equal(formatRelativeTime(NOW - 3 * 3_600_000, NOW), '3 小时前');
  });
});

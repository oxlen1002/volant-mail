import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatSummaryAsText, parseSummary } from './summary-format.ts';

const COMPLETE_SUMMARY = [
  '# 周牧请你在周五前确认展览合同',
  '! 收款账户与上次不同，付款前请电话核实',
  '- 场地费 12,800 元，含布展与撤展',
  '- 合同已附在邮件里，需要双方盖章',
  '> 确认合同条款并回复 | 12 月 25 日（周五）',
  '> 把盖章件寄回',
].join('\n');

describe('总结格式', () => {
  it('按行标记归类', () => {
    assert.deepEqual(parseSummary(COMPLETE_SUMMARY), {
      headline: '周牧请你在周五前确认展览合同',
      points: ['场地费 12,800 元，含布展与撤展', '合同已附在邮件里，需要双方盖章'],
      tasks: [
        { text: '确认合同条款并回复', due: '12 月 25 日（周五）' },
        { text: '把盖章件寄回', due: '' },
      ],
      warning: '收款账户与上次不同，付款前请电话核实',
      lastPart: 'task',
    });
  });

  it('随时知道正在写哪一部分', () => {
    const lines = COMPLETE_SUMMARY.split('\n');
    const partAfterEachLine = lines.map((_, index) => parseSummary(lines.slice(0, index + 1).join('\n')).lastPart);
    assert.deepEqual(partAfterEachLine, ['headline', 'warning', 'point', 'point', 'task', 'task']);
    assert.equal(parseSummary('').lastPart, null);
  });

  it('写到任意位置都能解析，已显示的内容不会消失', () => {
    let shownLength = 0;
    for (let length = 0; length <= COMPLETE_SUMMARY.length; length += 1) {
      const { headline, points, tasks, warning } = parseSummary(COMPLETE_SUMMARY.slice(0, length));
      const currentLength = [headline, ...points, ...tasks.flatMap(({ text, due }) => [text, due]), warning].join('').length;
      assert.ok(currentLength >= shownLength - 1, `写到第 ${length} 个字符时内容变少了`);
      shownLength = currentLength;
    }
  });

  it('兼容常见的格式偏差', () => {
    const summary = parseSummary('```\n**会议改到周四**\n* 地点不变\n1. 请带样品\n12.25 之前寄出\n- **预算**：`3000` 元\n```');
    assert.equal(summary.headline, '会议改到周四');
    assert.deepEqual(summary.points, ['地点不变', '请带样品', '12.25 之前寄出', '预算：3000 元']);
  });

  it('可以还原成便于粘贴的纯文字', () => {
    assert.equal(
      formatSummaryAsText(parseSummary('# 概括\n- 要点\n> 回复 | 周五\n! 小心')),
      '概括\n⚠ 小心\n• 要点\n□ 回复（周五）',
    );
  });
});

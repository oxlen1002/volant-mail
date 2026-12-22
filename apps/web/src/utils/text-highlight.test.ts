import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractKeywords, splitByKeywords } from './text-highlight.ts';

describe('extractKeywords', () => {
  it('去掉搜索语法，只留下需要高亮的词', () => {
    assert.deepEqual(extractKeywords('from:周牧 合同 is:unread has:attachment'), ['周牧', '合同']);
    assert.deepEqual(extractKeywords('发件人：周牧 主题:"设计 评审"'), ['周牧', '设计 评审']);
  });

  it('引号内的空格不拆分', () => {
    assert.deepEqual(extractKeywords('"quarterly report" 2026'), ['quarterly report', '2026']);
  });
});

describe('splitByKeywords', () => {
  it('不区分大小写，保留原文的写法', () => {
    assert.deepEqual(splitByKeywords('Hello hello', ['HELLO']), [
      { text: 'Hello', isMatch: true },
      { text: ' ', isMatch: false },
      { text: 'hello', isMatch: true },
    ]);
  });

  it('关键词里的特殊符号按字面匹配', () => {
    assert.deepEqual(splitByKeywords('价格 (含税)', ['(含税)']).at(-1), { text: '(含税)', isMatch: true });
  });

  it('没有关键词或没有命中时原样返回', () => {
    assert.deepEqual(splitByKeywords('正文', []), [{ text: '正文', isMatch: false }]);
    assert.deepEqual(splitByKeywords('正文', ['标题']), [{ text: '正文', isMatch: false }]);
  });
});

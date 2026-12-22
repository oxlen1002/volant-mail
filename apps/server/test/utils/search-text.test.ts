import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeFileName } from '../../src/utils/file-name.ts';
import { parseSearchQuery, segmentForIndex, toLikePattern } from '../../src/utils/search-text.ts';

describe('搜索语法', () => {
  it('中文逐字切分，拉丁词支持前缀匹配', () => {
    assert.equal(segmentForIndex('季度Q3报告'), '季 度 Q3 报 告');
    assert.equal(parseSearchQuery('报告 inv').matchExpression, '"报 告" AND "inv"*');
  });

  it('支持中英文限定词、中文冒号与引号', () => {
    const criteria = parseSearchQuery('发件人：周牧 to:lin subject:"季度 报告" is:未读 has:附件 预算');
    assert.equal(criteria.fromKeyword, '周牧');
    assert.equal(criteria.toKeyword, 'lin');
    assert.equal(criteria.isRead, false);
    assert.equal(criteria.hasAttachments, true);
    assert.equal(criteria.matchExpression, 'subject : "季 度 报 告" AND "预 算"');
    assert.equal(criteria.plainText, '季度 报告 预算');
  });

  it('普通文本里的冒号不会被误认为限定词', () => {
    assert.equal(parseSearchQuery('会议时间:三点').fromKeyword, null);
    assert.equal(parseSearchQuery('https://example.com').plainText, 'https://example.com');
  });

  it('LIKE 通配符被转义', () => {
    assert.equal(toLikePattern('50%_a\\'), '%50\\%\\_a\\\\%');
  });
});

describe('文件名清理', () => {
  it('去掉路径、控制符与伪装扩展名用的方向符', () => {
    assert.equal(sanitizeFileName('../../etc/passwd', '附件'), 'passwd');
    assert.equal(sanitizeFileName('C:\\temp\\报告.pdf', '附件'), '报告.pdf');
    assert.equal(sanitizeFileName('photo\u202egpj.exe', '附件'), 'photogpj.exe');
    assert.equal(sanitizeFileName('a<b>:c?.txt', '附件'), 'a_b__c_.txt');
    assert.equal(sanitizeFileName('...', '附件'), '附件');
  });

  it('过长时截断但保留扩展名', () => {
    const result = sanitizeFileName(`${'长'.repeat(300)}.xlsx`, '附件');
    assert.equal(result.length, 180);
    assert.ok(result.endsWith('.xlsx'));
  });
});

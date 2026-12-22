import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatBytes } from './byte-format.ts';
import { getFileKind } from './file-kind.ts';
import { getRegistrableDomain, inspectLink } from './link-safety.ts';
import { renderPlainText } from './plain-text.ts';
import { createStampOutline } from './stamp-outline.ts';
import { joinWithSpacing } from './text-spacing.ts';

describe('formatBytes', () => {
  it('小数只出现在个位数的较大单位上', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(1536), '1.5 KB');
    assert.equal(formatBytes(20 * 1024), '20 KB');
    assert.equal(formatBytes(3.25 * 1024 * 1024), '3.3 MB');
  });
});

describe('getFileKind', () => {
  it('按扩展名识别，未知类型使用通用图标', () => {
    assert.equal(getFileKind('报价单.XLSX').icon, 'file-xls');
    assert.equal(getFileKind('README').icon, 'file');
    assert.equal(getFileKind('.gitignore').icon, 'file');
  });
});

describe('inspectLink', () => {
  it('文字与真实域名属于不同所有者时给出提示', () => {
    const inspection = inspectLink('https://icbc.com.cn.login.example/', 'www.icbc.com.cn');
    assert.equal(inspection?.claimedHost, 'www.icbc.com.cn');
    assert.equal(inspection?.host, 'icbc.com.cn.login.example');
  });

  it('同一所有者的子域名、普通文字不提示', () => {
    assert.equal(inspectLink('https://click.example.com/abc', 'https://www.example.com/news')?.claimedHost, null);
    assert.equal(inspectLink('https://track.example.net/', '点击查看')?.claimedHost, null);
  });

  it('只处理网页链接', () => {
    assert.equal(inspectLink('mailto:a@example.com', 'a@example.com'), null);
    assert.equal(inspectLink('javascript:alert(1)', 'x'), null);
  });

  it('识别带二级后缀的国家域名', () => {
    assert.equal(getRegistrableDomain('mail.example.com.cn'), 'example.com.cn');
    assert.equal(getRegistrableDomain('a.b.example.org'), 'example.org');
  });
});

describe('renderPlainText', () => {
  it('转义标签并识别链接，结尾标点不属于链接', () => {
    const html = renderPlainText('<b>你好</b> 见 https://example.com/a?b=1&c=2。或写信到 me@example.com.');
    assert.match(html, /&lt;b&gt;你好&lt;\/b&gt;/);
    assert.match(html, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2">/);
    assert.match(html, /<a href="mailto:me@example\.com">me@example\.com<\/a>/);
  });

  it('连续的引用行合并成一个引用块', () => {
    const html = renderPlainText('好的\n\n> 第一行\n> 第二行');
    assert.equal(html.match(/<blockquote/g)?.length, 1);
    assert.match(html, /第一行\n第二行/);
  });
});

describe('joinWithSpacing', () => {
  it('只在中文与西文相接处补空格', () => {
    assert.equal(joinWithSpacing('更换', 'App Password'), '更换 App Password');
    assert.equal(joinWithSpacing('App Password', '已更新'), 'App Password 已更新');
    assert.equal(joinWithSpacing('请填写', '授权码'), '请填写授权码');
    assert.equal(joinWithSpacing('', '授权码'), '授权码');
  });
});

describe('createStampOutline', () => {
  it('四边齿孔数量正确，且首尾相接成闭合路径', () => {
    const outline = createStampOutline({ width: 48, height: 56, columns: 6, rows: 7, holeRadius: 2 });
    assert.equal(outline.match(/A2 2/g)?.length, 2 * (6 + 7));
    assert.ok(outline.startsWith('M0 0H2') && outline.endsWith('Z'));
  });
});

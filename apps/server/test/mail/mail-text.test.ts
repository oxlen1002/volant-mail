import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decodeEntities, htmlToPlainText } from '../../src/mail/text/html-text.ts';
import { buildPlainText } from '../../src/mail/outgoing/plain-text-builder.ts';
import { extractBodyHtml } from '../../src/mail/outgoing/quote-builder.ts';
import { createSnippet } from '../../src/mail/text/snippet.ts';

describe('HTML 转纯文本', () => {
  it('保留段落、列表与表格的阅读顺序', () => {
    const html = '<p>第一段</p><p>第二段<br>换行</p><ul><li>甲</li><li>乙</li></ul><table><tr><td>名称</td><td>数量</td></tr></table>';
    assert.equal(htmlToPlainText(html), '第一段\n\n第二段\n换行\n\n• 甲\n• 乙\n\n名称 数量');
  });

  it('去掉样式、脚本、注释与撑开预览的零宽字符', () => {
    const html = '<style>p{color:red}</style><!--[if mso]><p>隐藏</p><![endif]--><p>你好\u200b\u200c&zwnj;&nbsp;世界</p><script>alert(1)</script>';
    assert.equal(htmlToPlainText(html), '你好 世界');
  });

  it('样式块被截断时不会把 CSS 当成正文', () => {
    assert.equal(htmlToPlainText('<div>标题</div><style>.header { background: url('), '标题');
  });

  it('解码命名与数字实体，非法码点不会抛错', () => {
    assert.equal(decodeEntities('&lt;&#20320;&#x597D;&gt; &amp;copy; &unknown; &#x110000;'), '<你好> &copy; &unknown; ');
  });

  it('省略 </head> 的邮件不会丢失正文', () => {
    assert.equal(htmlToPlainText('<html><head><meta charset="utf-8"><title>标题</title><body><p>正文</p></body></html>'), '正文');
  });
});

describe('列表摘要', () => {
  it('回复邮件只展示新写的内容', () => {
    const text = '好的，周五见。\n\n在 2026年12月1日 10:00，周牧 <zhou@sandbox.test> 写道：\n> 周五有空吗？';
    assert.equal(createSnippet(text), '好的，周五见。');
    assert.equal(createSnippet('Sounds good.\n\nOn Tue, Dec 1, 2026 at 10:00 AM Zhou <z@x.test> wrote:\n> Lunch?'), 'Sounds good.');
  });

  it('没有附言的转发展示被转发的内容', () => {
    assert.equal(createSnippet('---------- 转发邮件 ----------\n会议改到三点'), '会议改到三点');
  });

  it('忽略分隔线与追踪长链接，并限制长度', () => {
    const text = `========\n查看详情 https://click.example.com/track/${'a'.repeat(200)}\n--------\n${'长'.repeat(400)}`;
    const snippet = createSnippet(text);
    assert.match(snippet, /^查看详情 长+$/);
    assert.equal(Array.from(snippet).length, 160);
  });
});

describe('外发邮件的纯文本版本', () => {
  it('引用逐行加上 "> "，引出原文的那一行与引用相连', () => {
    const html = [
      '<div>好的，周五见。</div><div><br></div><div class="volant-signature">林晚</div>',
      '<div class="volant-quote"><div><div><br></div>在 2026年12月1日，周牧 写道：</div>',
      '<blockquote><p>周五有空吗？</p><p>地点待定</p></blockquote></div>',
    ].join('');
    assert.equal(buildPlainText(html), '好的，周五见。\n\n林晚\n\n在 2026年12月1日，周牧 写道：\n> 周五有空吗？\n>\n> 地点待定');
  });

  it('多层引用逐层增加标记，引用之后的文字恢复正常', () => {
    const html = '<p>甲</p><blockquote>乙<blockquote>丙<br>&gt; 丁</blockquote>戊</blockquote><p>己</p>';
    assert.equal(buildPlainText(html), '甲\n> 乙\n>> 丙\n>>> 丁\n>\n> 戊\n\n己');
  });

  it('链接在文字后面补上地址；文字就是网址或位于引用中时不重复', () => {
    assert.equal(buildPlainText('<p>请看<a href="https://example.com/a?x=1&amp;y=2">评审纪要</a>。</p>'), '请看评审纪要 <https://example.com/a?x=1&y=2>。');
    assert.equal(buildPlainText('<a href="https://example.com/">example.com</a> <a href="mailto:me@example.com">me@example.com</a>'), 'example.com me@example.com');
    assert.equal(buildPlainText('<blockquote><a href="https://example.com/">原文链接</a></blockquote>'), '> 原文链接');
    assert.equal(buildPlainText('<a href="javascript:alert(1)">按钮</a>'), '按钮');
  });

  it('标签不成对时仍能得到完整文字', () => {
    assert.equal(buildPlainText('甲</blockquote>乙</a><blockquote>丙<a href="https://example.com'), '甲\n\n乙\n> 丙');
  });
});

describe('畸形正文', () => {
  const LENGTH = 300_000;
  const FRAGMENTS = ['<', '<p ', '<li ', '<br ', '<td ', '<a ', '<a href="', '<!--', '<meta ', '<html ', '<!doctype ', '<style ', '<style>', '<blockquote', '</a', '&#', ' ', '\n', '>'];
  const CONVERTERS: Array<[name: string, convert: (content: string) => unknown]> = [
    ['htmlToPlainText', htmlToPlainText],
    ['buildPlainText', buildPlainText],
    ['extractBodyHtml', (html) => extractBodyHtml({ html, text: null })],
    ['createSnippet', createSnippet],
  ];

  for (const [name, convert] of CONVERTERS) {
    it(`${name} 的处理时间与长度成正比，恶意邮件无法卡住后台`, () => {
      for (const fragment of FRAGMENTS) {
        const content = fragment.repeat(Math.ceil(LENGTH / fragment.length));
        const startedAt = performance.now();
        convert(content);
        const elapsedMs = Math.round(performance.now() - startedAt);
        assert.ok(elapsedMs < 1_500, `重复 ${JSON.stringify(fragment)} 耗时 ${elapsedMs}ms`);
      }
    });
  }
});

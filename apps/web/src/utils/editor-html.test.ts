import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';

// 被测模块在加载时就会创建净化器，因此要先准备好浏览器环境再动态引入
const { window } = new JSDOM('');
Object.assign(globalThis, { window, document: window.document, DOMParser: window.DOMParser });
const { extractWrittenText, prependPlainText, sanitizeToFragment, toEditorHtml, toStoredHtml } = await import('./editor-html.ts');

function sanitize(html: string): string {
  const container = window.document.createElement('div');
  container.append(sanitizeToFragment(html));
  return container.innerHTML;
}

describe('草稿与编辑器之间的转换', () => {
  const resolveInlineImage = (contentId: string): string | null => (contentId === 'logo@volant' ? '/api/drafts/1/attachments/2' : null);

  it('内嵌图片显示为本机地址，保存时还原为 cid', () => {
    const editorHtml = toEditorHtml('<p>图：<img src="cid:logo%40volant"></p>', resolveInlineImage);
    assert.match(editorHtml, /src="\/api\/drafts\/1\/attachments\/2"/);
    assert.equal(toStoredHtml(editorHtml), '<p>图：<img src="cid:logo@volant"></p>');
  });

  it('引用里的远程图片在编辑时不加载，寄出时保留原地址', () => {
    const editorHtml = toEditorHtml('<img src="https://cdn.example.com/a.png">', resolveInlineImage);
    assert.doesNotMatch(editorHtml, / src="https/);
    assert.equal(toStoredHtml(editorHtml), '<img src="https://cdn.example.com/a.png">');
  });

  it('只在本机有效的图片地址不会寄出去', () => {
    assert.equal(toStoredHtml('<p>文字<img src="blob:http://127.0.0.1/1"><img src="/api/x"></p>'), '<p>文字</p>');
  });
});

describe('粘贴与引用内容的净化', () => {
  it('去掉脚本、事件与会影响界面的样式，保留排版', () => {
    const html = sanitize(
      '<script>alert(1)</script><p onclick="alert(1)" style="position:fixed;top:0;color:red;background-image:url(https://evil.example/)">你好</p>',
    );
    assert.equal(html, '<p style="color:red">你好</p>');
  });

  it('样式表与可交互的标签不会进入应用页面', () => {
    assert.equal(sanitize('<style>body{display:none}</style><form><input value="x"><button>提交</button></form><b>正文</b>').replace(/提交/, ''), '<b>正文</b>');
  });
});

describe('extractWrittenText', () => {
  it('只统计自己写的文字，不含签名、引用与占位字符', () => {
    const html = '<div>\u200b好的</div><div class="volant-signature">林晚</div><div class="volant-quote">原文</div>';
    assert.equal(extractWrittenText(html), '好的');
    assert.equal(extractWrittenText('<div><br></div><div class="volant-signature">林晚</div>'), '');
  });
});

describe('prependPlainText', () => {
  it('快速回复的文字逐行转义，放在签名与引用之前', () => {
    const html = prependPlainText('<div class="volant-quote">原文</div>', '第一行\n\n<b>第三行</b>');
    assert.equal(html, '<div>第一行</div><div><br></div><div>&lt;b&gt;第三行&lt;/b&gt;</div><div class="volant-quote">原文</div>');
  });
});

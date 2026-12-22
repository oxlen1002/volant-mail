import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIMITS } from '@volant/shared/limits';
import { JSDOM } from 'jsdom';
import { TranslationSurface, type TranslationView } from './translation-surface.ts';

const { Node } = new JSDOM('').window;
Object.assign(globalThis, { Node });

const BASE_STYLE = '<style>.plain-text{white-space:pre-wrap}</style>';

interface Fixture {
  surface: TranslationSurface;
  body: HTMLElement;
  sources: string[];
  isTruncated: boolean;
  render: (translations: Record<string, string>, view?: TranslationView) => HTMLElement[];
}

function open(html: string): Fixture {
  const { document } = new JSDOM(`<!doctype html><head>${BASE_STYLE}</head><body>${html}</body>`).window;
  const surface = new TranslationSurface(document, 'zh-Hans');
  return {
    surface,
    body: document.body,
    ...surface.collect(),
    render: (translations, view = 'translated') => surface.render(new Map(Object.entries(translations)), view),
  };
}

/** 译文外面的包裹元素与位置标记不影响阅读，比较时忽略 */
function readHtml(body: HTMLElement): string {
  return body.innerHTML.replace(/<span class="volant-translation"[^>]*>|<!---->/g, '').replace(/<\/span>(?=<\/p>|$)/g, '');
}

describe('取出段落', () => {
  it('每个块级元素一段，跳过空白、数字与已经是中文的内容', () => {
    const { sources } = open('<h1>Your order</h1><table><tr><td>Total</td><td>¥128.00</td></tr></table><p>&nbsp;</p><p>感谢你的购买</p><p>See you soon.</p>');
    assert.deepEqual(sources, ['Your order', 'Total', 'See you soon.']);
  });

  it('连续两个换行分段，单个换行保留在段内', () => {
    const { sources } = open('Hi Lin,<br><br>The talk is confirmed.<br>Doors open at nine.<br> <br>Best,<br>Marta');
    assert.deepEqual(sources, ['Hi Lin,', 'The talk is confirmed.\nDoors open at nine.', 'Best,\nMarta']);
  });

  it('换行藏在行内元素里时同样分段', () => {
    const { sources } = open('<span style="color:#333">First paragraph.<br><br>Second paragraph.</span>');
    assert.deepEqual(sources, ['First paragraph.', 'Second paragraph.']);
  });

  it('加粗、链接与图片写成编号标签，整段只有一层包裹时不写', () => {
    const { sources } = open('<p>Please <b>confirm</b> by <a href="https://x.example"><i>Friday</i></a> <img src="a.png"> or call.</p><p><strong><a href="https://x.example">View invoice</a></strong></p>');
    assert.deepEqual(sources, ['Please <x1>confirm</x1> by <x2>Friday</x2> <x3/> or call.', 'View invoice']);
  });

  it('与周围文字看起来一样的 span 不写标签', () => {
    const { sources } = open('<p><span lang="en">Please check</span> <span>the deadline</span> <span style="font-weight:700">today</span>.</p>');
    assert.deepEqual(sources, ['Please check the deadline <x1>today</x1>.']);
  });

  it('纯文本按空行分段，把固定宽度的折行接回一整段', () => {
    const wrappedText = 'Thank you for registering for the spring conference in Lisbon,\nwhich takes place on the first weekend of April at the river\nterminal.';
    const { sources } = open(`<div class="plain-text">${wrappedText}\n\nRoom A\nRoom B\n</div>`);
    assert.deepEqual(sources, [wrappedText.replaceAll('\n', ' '), 'Room A\nRoom B']);
  });

  it('不翻译代码、隐藏的预览文字与没有展开的往来引用', () => {
    const { sources } = open(
      '<div style="display:none">Preview text</div><pre><code>npm run build</code></pre><details class="volant-fold"><summary>往来引用</summary><p>Earlier message</p></details><p>Visible text</p>',
    );
    assert.deepEqual(sources, ['Visible text']);
  });

  it('展开往来引用后单独取出其中的段落', () => {
    const { surface, body } = open('<p>Visible text</p><details class="volant-fold"><summary>往来引用</summary><p>Earlier message</p></details>');
    const fold = body.querySelector('details');
    assert.ok(fold);
    fold.open = true;
    assert.deepEqual(surface.collect(fold).sources, ['Earlier message']);
    assert.deepEqual(surface.collect(fold).sources, [], '收起后再展开不应重复取出');
  });

  it('翻译之前就展开着的往来引用随正文一起取出，之后不再重复', () => {
    const { surface, body, sources } = open('<p>Visible text</p><details class="volant-fold" open><summary>往来引用</summary><p>Earlier message</p></details>');
    assert.deepEqual(sources, ['Visible text', 'Earlier message']);
    const fold = body.querySelector('details');
    assert.ok(fold);
    assert.deepEqual(surface.collect(fold).sources, []);
  });

  it('超过总字数后不再取，并如实说明', () => {
    const paragraph = `${'word '.repeat(1_500)}`.trim();
    const { sources, isTruncated } = open(`<p>${paragraph}</p>`.repeat(20));
    assert.equal(isTruncated, true);
    assert.equal(sources.length, Math.floor(LIMITS.translationTotalLength / paragraph.length));
  });
});

describe('放回译文', () => {
  it('译文沿用原来的链接与强调，语序可以变化', () => {
    const { body, render } = open('<p>Please <b>confirm</b> by <a href="https://x.example">Friday</a>.</p>');
    render({ 'Please <x1>confirm</x1> by <x2>Friday</x2>.': '请在<x2>周五</x2>前<x1>确认</x1>。' });
    assert.equal(readHtml(body), '<p>请在<a href="https://x.example">周五</a>前<b>确认</b>。</p>');
  });

  it('译文里的标记一律按文字显示', () => {
    const { body, render } = open('<p>Hello there</p>');
    render({ 'Hello there': '你好<img src=x onerror=alert(1)><script>alert(1)</script>' });
    assert.equal(body.querySelector('img, script'), null);
    assert.match(body.textContent ?? '', /<script>alert\(1\)<\/script>/);
  });

  it('模型漏掉链接与图片时补在末尾，标签写错也不丢文字', () => {
    const { body, render } = open('<p>Read the <a href="https://x.example/doc">guide</a> <img src="a.png"> first.</p><p>Call <b>me</b> later</p>');
    render({
      'Read the <x1>guide</x1> <x2/> first.': '请先阅读指南。',
      'Call <x1>me</x1> later': '</x1>稍后<x7>打给</x7><x1>我<x1>。',
    });
    const [firstParagraph, secondParagraph] = [...body.querySelectorAll('p')];
    assert.equal(firstParagraph?.querySelector('a')?.getAttribute('href'), 'https://x.example/doc');
    assert.equal(firstParagraph?.querySelectorAll('img').length, 1);
    assert.equal(secondParagraph?.textContent, '稍后打给我。');
  });

  it('链接的文字被漏译时用原文补上，不留下空链接', () => {
    const { body, render } = open('<p>Open the <a href="https://x.example">dashboard</a> now</p>');
    render({ 'Open the <x1>dashboard</x1> now': '现在打开<x1/>' });
    assert.equal(body.querySelector('a')?.textContent, 'dashboard');
  });

  it('段内换行在网页正文里用换行元素，在纯文本里用换行符', () => {
    const richText = open('<p>Best,<br>Marta</p>');
    richText.render({ 'Best,\nMarta': '祝好\nMarta' });
    assert.equal(readHtml(richText.body), '<p>祝好<br>Marta</p>');

    const plainText = open('<div class="plain-text">Best,\nMarta\n\nPS: see you</div>');
    plainText.render({ 'Best,\nMarta': '祝好\nMarta' });
    assert.equal(plainText.body.textContent, '祝好\nMarta\n\nPS: see you');
  });
});

describe('切换视图', () => {
  const HTML = '<p>Hello <b>Lin</b></p><p>See you</p>';
  const TRANSLATIONS = { 'Hello <x1>Lin</x1>': '你好，<x1>Lin</x1>' };

  it('看原文时文档与翻译之前完全一致', () => {
    const { body, render } = open(HTML);
    render(TRANSLATIONS, 'translated');
    render(TRANSLATIONS, 'bilingual');
    render(TRANSLATIONS, 'original');
    assert.equal(body.innerHTML, HTML);
  });

  it('对照时原文在上、译文在下，没有译文的段落只显示原文', () => {
    const { body, render } = open(HTML);
    render(TRANSLATIONS, 'bilingual');
    assert.deepEqual([...body.querySelectorAll('p')].map(({ textContent }) => textContent), ['Hello Lin你好，Lin', 'See you']);
  });

  it('只把新出现的译文告诉调用方，已经显示的不会重复播放动画', () => {
    const { render } = open(HTML);
    assert.equal(render(TRANSLATIONS).length, 1);
    assert.equal(render(TRANSLATIONS).length, 0);
    assert.equal(render({ ...TRANSLATIONS, 'See you': '再见' }).length, 1);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { DARK_PAPER_COLOR } from './dark-mail-colors.ts';

// 净化库在加载时读取全局 window，因此要先准备好环境再动态引入被测模块
Object.assign(globalThis, { window: new JSDOM('').window });
const { buildMailDocument, renderMail } = await import('./mail-html.ts');

const PAGE_ORIGIN = 'http://127.0.0.1:27460';

function render(bodyHtml: string, overrides: Partial<Parameters<typeof renderMail>[0]> = {}): ReturnType<typeof renderMail> {
  return renderMail({
    bodyHtml,
    bodyText: null,
    allowRemoteImages: false,
    resolveInlineImage: () => null,
    pageOrigin: PAGE_ORIGIN,
    ...overrides,
  });
}

describe('净化', () => {
  it('移除脚本、事件属性与危险协议', () => {
    const { body } = render(
      '<script>alert(1)</script><p onclick="alert(1)">正文</p><a href="javascript:alert(1)">链接</a><img src="x" onerror="alert(1)">',
    );
    assert.doesNotMatch(body, /script|onclick|onerror/i);
    assert.match(body, /正文/);
  });

  it('移除可以提交数据或嵌入外部内容的标签', () => {
    const { body } = render(
      '<form action="https://phish.example"><input name="password"><button>登录</button></form><iframe src="https://x.example"></iframe><svg><a href="https://x.example"/></svg><base href="https://x.example">',
    );
    assert.doesNotMatch(body, /<(form|input|button|iframe|svg|base)/i);
  });

  it('保留包在注释里的 Outlook 样式', () => {
    const { styles } = render('<html><head><style><!-- p.MsoNormal{margin:0} --></style></head><body><p class="MsoNormal">你好</p></body></html>');
    assert.match(styles, /p\.MsoNormal\{margin:0\}/);
  });

  it('清除会让正文无限增高的视口单位', () => {
    const { body, styles } = render('<style>.hero{min-height:100vh}</style><p></p><div style="height:50vh">100vh 是一个单位</div>');
    assert.doesNotMatch(styles + body.replace('100vh 是一个单位', ''), /vh/);
    assert.match(body, /100vh 是一个单位/);
  });
});

describe('图片', () => {
  it('未获同意前不包含任何远程图片地址，并统计数量', () => {
    const mail = render('<img src="https://cdn.example/a.png" width="600"><img src="//cdn.example/b.png" srcset="https://cdn.example/b2.png 2x">');
    assert.equal(mail.blockedImageCount, 2);
    assert.doesNotMatch(mail.body, /cdn\.example/);
  });

  it('同意后加载远程图片，但始终移除追踪像素', () => {
    const mail = render(
      '<img src="https://cdn.example/a.png"><img src="https://t.example/open.gif" width="1" height="1"><img src="https://t.example/o2.gif" style="display:none">',
      { allowRemoteImages: true },
    );
    assert.equal(mail.trackerCount, 2);
    assert.equal(mail.blockedImageCount, 0);
    assert.match(mail.body, /cdn\.example\/a\.png/);
    assert.doesNotMatch(mail.body, /t\.example/);
  });

  it('把 cid 引用替换成附件地址，兼容编码过的写法', () => {
    const { body } = render('<img src="cid:logo%40mail">', {
      resolveInlineImage: (contentId) => (contentId === 'logo@mail' ? '/api/messages/1/attachments/2/content' : null),
    });
    assert.match(body, /src="http:\/\/127\.0\.0\.1:27460\/api\/messages\/1\/attachments\/2\/content"/);
  });

  it('不允许邮件向本程序发请求', () => {
    const { body } = render(`<img src="${PAGE_ORIGIN}/api/messages/1/source"><img src="/launch?token=1">`, { allowRemoteImages: true });
    assert.doesNotMatch(body, /src=/);
  });

  it('背景图计入被拦截的数量', () => {
    assert.equal(render('<table background="https://cdn.example/bg.png"><tr><td>内容</td></tr></table>').blockedImageCount, 1);
    assert.equal(render('<div style="background:url(https://cdn.example/bg.png)">内容</div>').blockedImageCount, 1);
  });
});

describe('引用折叠', () => {
  it('回复中的历史邮件收进可展开区域', () => {
    const { body } = render('<div>好的，明天见。</div><blockquote type="cite">原来的内容</blockquote>');
    assert.match(body, /好的，明天见。<\/div><details class="volant-fold"><summary>往来引用<\/summary><blockquote/);
  });

  it('Outlook 的历史邮件位于标记之后，一并折叠', () => {
    const { body } = render('<p>收到</p><div id="appendonsend"></div><hr><div id="divRplyFwdMsg">发件人：甲</div><div>原文</div>');
    assert.match(body, /<details[^>]*>.*原文<\/div><\/details>/s);
  });

  it('转发的邮件与只有引用的邮件不折叠', () => {
    assert.doesNotMatch(render('<p>供参考</p><div class="gmail_quote">---------- Forwarded message ---------<br>正文</div>').body, /<details/);
    assert.doesNotMatch(render('<blockquote type="cite">只有引用</blockquote>').body, /<details/);
  });
});

describe('配色与文档', () => {
  it('只在深色模式下改写邮件自带的配色', () => {
    const html = '<style>.card{background:#ffffff}</style><table bgcolor="#fff"><tr><td style="color:#000">内容</td></tr></table>';
    const light = render(html);
    assert.match(light.styles + light.body, /background:#ffffff.*bgcolor="#fff".*color:#000/s);
    const dark = render(html, { isDark: true });
    assert.match(dark.styles + dark.body, new RegExp(`background:${DARK_PAPER_COLOR}.*bgcolor="${DARK_PAPER_COLOR}".*color:#eeeeee`, 's'));
  });

  it('文档策略默认禁止脚本与远程图片，只有同意后才放行图片', () => {
    const mail = render('<p>内容</p>');
    const options = { mail, appearance: 'light', fontSize: 15, pageOrigin: PAGE_ORIGIN } as const;
    const blocked = buildMailDocument({ ...options, allowRemoteImages: false });
    assert.match(blocked, /default-src 'none'; img-src http:\/\/127\.0\.0\.1:27460 data:;/);
    assert.match(buildMailDocument({ ...options, allowRemoteImages: true }), /img-src http:\/\/127\.0\.0\.1:27460 data: https: http:;/);
  });

  it('纯文本邮件保留换行', () => {
    const mail = renderMail({ bodyHtml: null, bodyText: '第一行\n第二行', allowRemoteImages: false, resolveInlineImage: () => null, pageOrigin: PAGE_ORIGIN });
    assert.match(mail.body, /第一行\n第二行/);
  });
});

describe('畸形正文', () => {
  const LENGTH = 200_000;
  const fill = (fragment: string): string => fragment.repeat(Math.ceil(LENGTH / fragment.length));

  function measure(run: () => unknown): number {
    const startedAt = performance.now();
    run();
    return Math.round(performance.now() - startedAt);
  }

  it('残缺的标签与样式不会让界面卡死', () => {
    const documents = {
      未闭合的样式表: fill('<style>'),
      残缺的样式标签: fill('<style '),
      未闭合的样式地址: `<style>p{background:${fill('url(')}}</style><p>内容</p>`,
      超长空白的样式地址: `<p style="background:url(${fill(' ')}">内容</p>`,
      超长数字: `<style>p{height:${fill('9')}}</style><p>内容</p>`,
    };
    for (const [name, html] of Object.entries(documents)) {
      const elapsedMs = measure(() => render(html, { isDark: true }));
      assert.ok(elapsedMs < 2_000, `${name} 耗时 ${elapsedMs}ms`);
    }
  });

  it('纯文本里超长的单词与标点不会让界面卡死', () => {
    for (const text of [fill('a'), fill('a.'), `https://example.com/${fill(')')}a`, `https://example.com/${fill(').')}`, fill('a@'), fill('> ')]) {
      const elapsedMs = measure(() => render('', { bodyHtml: null, bodyText: text }));
      assert.ok(elapsedMs < 2_000, `${text.slice(0, 24)}… 耗时 ${elapsedMs}ms`);
    }
  });

  it('文字颜色与视口高度的改写不受影响', () => {
    const { styles } = render('<style>.hero{min-height:100vh;height:33.3333vh;color:#000;background:url( "https://cdn.example.com/a.png" )}</style><p>内容</p>', { isDark: true });
    assert.match(styles, /min-height:0px;height:0px;color:#eeeeee/);
    assert.equal(render('<p style="background:url( &quot;https://cdn.example.com/a.png&quot; )">内容</p>').blockedImageCount, 1);
  });
});

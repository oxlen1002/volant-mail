import DOMPurify from 'dompurify';
import { darkenMail } from './dark-mail-colors.ts';
import { renderPlainText } from './plain-text.ts';

/**
 * 邮件正文的显示流程：净化 → 处理图片 → 折叠引用 → 适配深色 → 拼成独立文档，最终放进禁止脚本的 iframe。
 * 任何一层被绕过，后面还有浏览器沙盒与文档内的内容安全策略兜底。
 * 正文可能是故意构造的畸形内容，这里的正则都避免了反复回扫，处理时间与长度成正比。
 */

/** 可以提交数据、嵌入外部内容或改变页面基准地址的标签，正常邮件不需要它们 */
const FORBIDDEN_TAGS = [
  'form', 'input', 'button', 'textarea', 'select', 'option', 'label', 'fieldset', 'dialog',
  'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal',
  'svg', 'math', 'audio', 'video', 'source', 'track', 'canvas',
  'base', 'link', 'meta', 'script', 'noscript', 'template', 'slot',
];
const FORBIDDEN_ATTRIBUTES = ['srcset', 'sizes', 'ping', 'autofocus', 'contenteditable', 'tabindex', 'accesskey', 'popover', 'popovertarget'];

const REMOTE_URL = /^(?:https?:)?\/\//i;
const REMOTE_CSS_URL = /url\(\s*(?:(?:"|'|&quot;)\s*)?(?:https?:)?\/\//i;
const CONTENT_ID_URL = /^cid:/i;
const INVISIBLE_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0+)?\s*(?:;|$)/i;
/** 以视口高度排版的内容会随 iframe 一起长高，造成无限增长 */
const VIEWPORT_HEIGHT_UNIT = /(?<![\d.])(?:\d{0,8}\.)?\d{1,20}[dsl]?vh\b/gi;

const TRACKER_MAX_SIZE = 2;
/** 宽度超过该值的图片视为版面主图，按容器宽度等比缩放 */
const FLUID_IMAGE_MIN_WIDTH = 320;

/** 各家邮箱在回复时包裹历史邮件的标记 */
const QUOTE_SELECTOR = [
  '.volant-quote', '.gmail_quote_container', '.gmail_quote', '.yahoo_quoted', '.protonmail_quote',
  '#isReplyContent', '#appendonsend', '#divRplyFwdMsg', '.moz-cite-prefix', '[id^="lark-mail-quote"]',
  'includetail', 'blockquote[type="cite"]',
].join(',');
/** 这些标记只是历史邮件的开头，正文在它后面的兄弟节点里 */
const LEADING_QUOTE_SELECTOR = '#appendonsend, #divRplyFwdMsg, .moz-cite-prefix';
const FORWARD_HINT = /转发的邮件|转发邮件|forwarded message|begin forwarded/i;
const FORWARD_HINT_RANGE = 240;

/** 占位图：保持版面，同时不发出任何网络请求 */
const PLACEHOLDER_IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="56"/>')}`;

export interface MailRenderOptions {
  bodyHtml: string | null;
  bodyText: string | null;
  allowRemoteImages: boolean;
  /** 把正文里的 cid 引用换成附件地址；找不到时返回 null */
  resolveInlineImage: (contentId: string) => string | null;
  pageOrigin: string;
  /** 把邮件自带的配色改写成适合深色背景的颜色 */
  isDark?: boolean;
}

export interface RenderedMail {
  styles: string;
  body: string;
  /** 等待用户同意后才加载的远程图片 */
  blockedImageCount: number;
  /** 用于记录阅读行为的隐形图片，任何情况下都不加载 */
  trackerCount: number;
}

/** original：在深色界面里仍以白纸和原始配色显示 */
export type MailAppearance = 'light' | 'dark' | 'original';

interface ImageStatistics {
  blockedImageCount: number;
  trackerCount: number;
}

// ---------- 净化 ----------

/** Outlook 习惯把样式包在注释里，净化库会因此丢弃整段样式，造成段落间距错乱 */
function unwrapStyleComments(html: string): string {
  return html.replace(/(<style\b[^>]*(?:>|$))([\s\S]*?)(<\/style\s*>|$)/gi, (_match, open: string, css: string, close: string) =>
    [open, css.replace(/<!--|-->/g, ''), close].join(''),
  );
}

function sanitizeDocument(html: string): { head: HTMLElement; body: HTMLElement } {
  const root = DOMPurify.sanitize(unwrapStyleComments(html), {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ADD_TAGS: ['includetail', 'center'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  // 内容被全部清除时没有根元素，按空白邮件处理
  const { head, body } = root?.ownerDocument ?? document.implementation.createHTMLDocument('');
  return { head, body: body as HTMLElement };
}

function findStyleSheets(head: HTMLElement, body: HTMLElement): HTMLStyleElement[] {
  return [...head.querySelectorAll('style'), ...body.querySelectorAll('style')];
}

// ---------- 图片 ----------

function readPixelSize(image: Element, dimension: 'width' | 'height'): number | null {
  const styleMatch = new RegExp(`(?:^|[;\\s])${dimension}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, 'i').exec(image.getAttribute('style') ?? '');
  const attribute = image.getAttribute(dimension)?.trim() ?? '';
  const rawSize = styleMatch?.[1] ?? (/^\d+(?:\.\d+)?(?:px)?$/.test(attribute) ? Number.parseFloat(attribute) : null);
  return rawSize === null ? null : Number(rawSize);
}

function isTracker(image: Element): boolean {
  const width = readPixelSize(image, 'width');
  const height = readPixelSize(image, 'height');
  const isTiny = width !== null && height !== null && width <= TRACKER_MAX_SIZE && height <= TRACKER_MAX_SIZE;
  return isTiny || INVISIBLE_STYLE.test(image.getAttribute('style') ?? '');
}

function isOwnOrigin(source: string, pageOrigin: string): boolean {
  return URL.parse(source, pageOrigin)?.origin === pageOrigin;
}

function processImage(image: Element, options: MailRenderOptions, statistics: ImageStatistics): void {
  const source = image.getAttribute('src')?.trim() ?? '';
  if ((readPixelSize(image, 'width') ?? 0) >= FLUID_IMAGE_MIN_WIDTH) {
    image.classList.add('volant-fluid');
  }
  if (CONTENT_ID_URL.test(source)) {
    const inlineSource = options.resolveInlineImage(decodeContentId(source));
    if (inlineSource) {
      image.setAttribute('src', new URL(inlineSource, options.pageOrigin).href);
    } else {
      image.removeAttribute('src');
    }
    return;
  }
  if (/^data:image\//i.test(source)) {
    return;
  }
  // 指向本程序自身的地址只可能是探测，相对地址在邮件里没有意义
  if (!REMOTE_URL.test(source) || isOwnOrigin(source, options.pageOrigin)) {
    image.removeAttribute('src');
    return;
  }
  if (isTracker(image)) {
    statistics.trackerCount += 1;
    image.remove();
    return;
  }
  if (options.allowRemoteImages) {
    image.setAttribute('referrerpolicy', 'no-referrer');
    return;
  }
  statistics.blockedImageCount += 1;
  image.setAttribute('src', PLACEHOLDER_IMAGE);
  image.classList.add('volant-blocked');
}

export function decodeContentId(source: string): string {
  const contentId = source.replace(CONTENT_ID_URL, '').trim();
  try {
    return decodeURIComponent(contentId);
  } catch {
    return contentId;
  }
}

/** 背景图由文档策略统一拦截，这里只负责计数，让用户知道有内容没有显示 */
function processBackgrounds(head: HTMLElement, body: HTMLElement, options: MailRenderOptions, statistics: ImageStatistics): void {
  let hasRemoteBackground = findStyleSheets(head, body).some((style) => REMOTE_CSS_URL.test(style.textContent ?? ''));
  for (const element of [body, ...body.querySelectorAll('[style], [background]')]) {
    const background = element.getAttribute('background')?.trim() ?? '';
    if (background) {
      const isRemote = REMOTE_URL.test(background) && !isOwnOrigin(background, options.pageOrigin);
      hasRemoteBackground ||= isRemote;
      if (!isRemote || !options.allowRemoteImages) {
        element.removeAttribute('background');
      }
    }
    hasRemoteBackground ||= REMOTE_CSS_URL.test(element.getAttribute('style') ?? '');
  }
  if (hasRemoteBackground && !options.allowRemoteImages) {
    statistics.blockedImageCount += 1;
  }
}

// ---------- 版面 ----------

function neutralizeViewportUnits(head: HTMLElement, body: HTMLElement): void {
  for (const style of findStyleSheets(head, body)) {
    style.textContent = (style.textContent ?? '').replace(VIEWPORT_HEIGHT_UNIT, '0px');
  }
  for (const element of [body, ...body.querySelectorAll('[style*="vh"]')]) {
    const style = element.getAttribute('style');
    if (style) {
      element.setAttribute('style', style.replace(VIEWPORT_HEIGHT_UNIT, '0px'));
    }
  }
}

function hasContentBefore(body: HTMLElement, element: Element): boolean {
  const range = body.ownerDocument.createRange();
  range.setStart(body, 0);
  range.setEndBefore(element);
  return range.toString().trim() !== '' || range.cloneContents().querySelector('img') !== null;
}

/** 把历史邮件收进可展开的区域，让新内容一眼可见；转发的内容本身就是重点，不折叠 */
function foldQuote(body: HTMLElement): void {
  const quote = body.querySelector(QUOTE_SELECTOR);
  if (!quote || !hasContentBefore(body, quote)) {
    return;
  }
  const quotedNodes: Node[] = [quote];
  if (quote.matches(LEADING_QUOTE_SELECTOR)) {
    for (let sibling = quote.nextSibling; sibling; sibling = sibling.nextSibling) {
      quotedNodes.push(sibling);
    }
  }
  const leadingText = quotedNodes.map((node) => node.textContent ?? '').join(' ').trim().slice(0, FORWARD_HINT_RANGE);
  if (FORWARD_HINT.test(leadingText)) {
    return;
  }
  const { ownerDocument } = body;
  const fold = ownerDocument.createElement('details');
  fold.className = 'volant-fold';
  const summary = ownerDocument.createElement('summary');
  summary.textContent = '往来引用';
  quote.before(fold);
  fold.append(summary, ...quotedNodes);
}

export function renderMail(options: MailRenderOptions): RenderedMail {
  const { head, body } = sanitizeDocument(options.bodyHtml ?? renderPlainText(options.bodyText ?? ''));
  const statistics: ImageStatistics = { blockedImageCount: 0, trackerCount: 0 };
  for (const image of body.querySelectorAll('img')) {
    processImage(image, options, statistics);
  }
  processBackgrounds(head, body, options, statistics);
  neutralizeViewportUnits(head, body);
  foldQuote(body);
  if (options.isDark) {
    darkenMail(findStyleSheets(head, body), body);
  }
  for (const link of body.querySelectorAll('a[href]')) {
    link.setAttribute('rel', 'noopener noreferrer');
    link.setAttribute('target', '_blank');
  }
  return {
    styles: [...head.querySelectorAll('style')].map((style) => style.outerHTML).join(''),
    body: body.outerHTML,
    ...statistics,
  };
}

// ---------- 拼装文档 ----------

const LIGHT_PALETTE = '--ink:#0b1230;--muted:#5a6283;--link:#1534d1;--line:#ccd2e6;--wash:#eef1fb;color-scheme:light;';
const DARK_PALETTE = '--ink:#eaedfb;--muted:#959dbb;--link:#9db4ff;--line:#3a4262;--wash:#232a42;color-scheme:dark;';

const APPEARANCE_STYLES: Record<MailAppearance, string> = {
  light: `:root{${LIGHT_PALETTE}}`,
  dark: `:root{${DARK_PALETTE}}`,
  original: `:root{${LIGHT_PALETTE}} html{background:#fff;} body{padding:20px 22px;}`,
};

const BASE_STYLE = `
html{overflow-x:auto;overflow-y:hidden;}
::-webkit-scrollbar{width:12px;height:12px;}
::-webkit-scrollbar-thumb{border:3px solid transparent;border-radius:6px;background:var(--line) content-box;}
body{margin:0;color:var(--ink);font-family:"Segoe UI Variable Text",-apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei UI",sans-serif;line-height:1.7;overflow-wrap:break-word;}
html,body{height:auto!important;min-height:0!important;}
a{color:var(--link);}
img{max-width:100%;}
img.volant-fluid{height:auto!important;}
img.volant-blocked{min-width:28px;border-radius:4px;background:var(--wash);outline:1px dashed var(--line);outline-offset:-1px;object-fit:cover;}
img.volant-blocked:not([height]){height:56px!important;}
pre{white-space:pre-wrap;}
.plain-text{white-space:pre-wrap;}
blockquote[type="cite"],.volant-quote blockquote{margin:8px 0 0;padding:0 0 0 14px;border-left:3px solid var(--line);color:var(--muted);}
.volant-fold{margin-top:20px;}
.volant-fold>summary{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 11px;border-radius:13px;background:var(--wash);color:var(--muted);font-size:12.5px;line-height:1;list-style:none;cursor:pointer;user-select:none;}
.volant-fold>summary::before{content:"•••";font-size:9px;letter-spacing:1px;}
.volant-fold[open]>summary{margin-bottom:12px;}
:root[data-translation="bilingual"] .volant-translation{display:block;margin:4px 0 2px;padding:3px 9px;border-radius:6px;background:color-mix(in srgb,var(--link) 9%,transparent);}
`;

interface MailDocumentOptions {
  mail: RenderedMail;
  appearance: MailAppearance;
  fontSize: number;
  allowRemoteImages: boolean;
  pageOrigin: string;
}

export function buildMailDocument({ mail, appearance, fontSize, allowRemoteImages, pageOrigin }: MailDocumentOptions): string {
  const imageSources = [pageOrigin, 'data:', ...(allowRemoteImages ? ['https:', 'http:'] : [])].join(' ');
  const securityPolicy = `default-src 'none'; img-src ${imageSources}; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'`;
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${securityPolicy}">`,
    '<meta name="referrer" content="no-referrer">',
    `<style>${BASE_STYLE}body{font-size:${fontSize}px;}</style>`,
    mail.styles,
    // 放在邮件自带样式之后，避免被覆盖
    `<style>${APPEARANCE_STYLES[appearance]}</style>`,
    `</head>${mail.body}</html>`,
  ].join('');
}

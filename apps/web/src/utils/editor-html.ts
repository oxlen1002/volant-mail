import DOMPurify from 'dompurify';
import { decodeContentId } from './mail-html.ts';
import { escapeHtml } from './plain-text.ts';

/**
 * 写信编辑器与草稿之间的格式转换。
 * 草稿里保存的是标准邮件写法（内嵌图片用 cid 引用、远程图片保留原地址）；
 * 编辑器里则换成可以显示的本机地址，并让引用中的远程图片保持不加载。
 */

export const QUOTE_SELECTOR = '.volant-quote';
export const SIGNATURE_SELECTOR = '.volant-signature';

const CONTENT_ID_ATTRIBUTE = 'data-content-id';
const REMOTE_SOURCE_ATTRIBUTE = 'data-remote-src';

const FORBIDDEN_TAGS = [
  'style', 'link', 'meta', 'base', 'script', 'noscript', 'template', 'slot', 'title',
  'form', 'input', 'button', 'textarea', 'select', 'option', 'label', 'fieldset', 'dialog', 'details', 'summary',
  'iframe', 'object', 'embed', 'svg', 'math', 'audio', 'video', 'source', 'track', 'canvas', 'picture',
];
const FORBIDDEN_ATTRIBUTES = ['srcset', 'sizes', 'background', 'id', 'contenteditable', 'tabindex', 'autofocus', 'accesskey', 'popover'];

/** 编辑器直接位于应用页面里，只放行排版相关的样式；定位、动画与网络地址一律去掉 */
const SAFE_STYLE_PROPERTY =
  /^(?:color|background-color|direction|float|clear|display|vertical-align|table-layout|line-height|letter-spacing|overflow-wrap|font(?:-.+)?|text-(?:align|decoration.*|indent|transform)|white-space.*|word-(?:break|wrap|spacing)|(?:margin|padding|border)(?:-.+)?|(?:min-|max-)?(?:width|height)|list-style-(?:type|position))$/;
const NETWORK_STYLE_VALUE = /url\(|image-set\(|expression\(/i;

const PLACEHOLDER_SOURCE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="56"/>')}`;

type ResolveInlineImage = (contentId: string) => string | null;

const editorPurifier = DOMPurify(window);
const styleParser = document.implementation.createHTMLDocument('').createElement('span');

function filterStyle(cssText: string): string {
  styleParser.setAttribute('style', cssText);
  const { style } = styleParser;
  return Array.from(style)
    .filter((property) => SAFE_STYLE_PROPERTY.test(property) && !NETWORK_STYLE_VALUE.test(style.getPropertyValue(property)))
    .map((property) => `${property}:${style.getPropertyValue(property)}`)
    .join(';');
}

editorPurifier.addHook('uponSanitizeAttribute', (_element, attribute) => {
  if (attribute.attrName === 'style') {
    attribute.attrValue = filterStyle(attribute.attrValue);
    attribute.keepAttr = attribute.attrValue !== '';
  }
});

/** 供编辑器在载入、粘贴时调用 */
export function sanitizeToFragment(html: string): DocumentFragment {
  const fragment = editorPurifier.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    ADD_ATTR: [CONTENT_ID_ATTRIBUTE, REMOTE_SOURCE_ATTRIBUTE],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  return fragment ? document.importNode(fragment, true) : document.createDocumentFragment();
}

function parseInertly(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, 'text/html').body;
}

/** 草稿 → 编辑器 */
export function toEditorHtml(storedHtml: string, resolveInlineImage: ResolveInlineImage): string {
  const body = parseInertly(storedHtml);
  for (const image of body.querySelectorAll('img')) {
    const source = image.getAttribute('src')?.trim() ?? '';
    image.removeAttribute(CONTENT_ID_ATTRIBUTE);
    image.removeAttribute(REMOTE_SOURCE_ATTRIBUTE);
    if (/^cid:/i.test(source)) {
      const contentId = decodeContentId(source);
      const localSource = resolveInlineImage(contentId);
      image.setAttribute(CONTENT_ID_ATTRIBUTE, contentId);
      image.setAttribute('src', localSource ?? PLACEHOLDER_SOURCE);
    } else if (/^https?:/i.test(source)) {
      image.setAttribute(REMOTE_SOURCE_ATTRIBUTE, source);
      image.setAttribute('src', PLACEHOLDER_SOURCE);
    }
  }
  return body.innerHTML;
}

/** 编辑器 → 草稿 */
export function toStoredHtml(editorHtml: string): string {
  const body = parseInertly(editorHtml);
  for (const image of body.querySelectorAll('img')) {
    const contentId = image.getAttribute(CONTENT_ID_ATTRIBUTE);
    const remoteSource = image.getAttribute(REMOTE_SOURCE_ATTRIBUTE);
    image.removeAttribute(CONTENT_ID_ATTRIBUTE);
    image.removeAttribute(REMOTE_SOURCE_ATTRIBUTE);
    if (contentId) {
      image.setAttribute('src', `cid:${contentId}`);
    } else if (remoteSource && /^https?:/i.test(remoteSource)) {
      image.setAttribute('src', remoteSource);
    } else if (!/^(?:https?:|data:image\/)/i.test(image.getAttribute('src') ?? '')) {
      // 指向本机服务的地址对收件人没有意义
      image.remove();
    }
  }
  return body.innerHTML;
}

function readVisibleText(body: HTMLElement): string {
  // 编辑器会用零宽空格占位，不算作内容
  return (body.textContent ?? '').replace(/\u200b/g, '').trim();
}

export function extractPlainText(html: string): string {
  return readVisibleText(parseInertly(html));
}

/** 用户自己写的文字，不含签名与引用；用于判断是否空白以及附件提醒 */
export function extractWrittenText(html: string): string {
  const body = parseInertly(html);
  for (const element of body.querySelectorAll(`${QUOTE_SELECTOR}, ${SIGNATURE_SELECTOR}`)) {
    element.remove();
  }
  return readVisibleText(body);
}

/** 不经过编辑器直接给草稿加上文字（快速回复），引用的原文同样要先净化 */
export function prependPlainText(storedHtml: string, text: string): string {
  const container = document.createElement('div');
  container.append(sanitizeToFragment(toEditorHtml(storedHtml, () => null)));
  const lines = text.trim().split(/\r?\n/).map((line) => `<div>${escapeHtml(line) || '<br>'}</div>`);
  return lines.join('') + toStoredHtml(container.innerHTML);
}

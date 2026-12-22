import { decodeEntities, escapeHtml, htmlToPlainText } from '../text/html-text.ts';

/** 私有区字符：转换期间标出引用的起止，不会留在最终文字里 */
const QUOTE_START = '\ue000';
const QUOTE_END = '\ue001';
const QUOTE_BOUNDARY = /([\ue000\ue001])/;

const QUOTE_AND_LINK_TAGS = /<(\/?)(blockquote|a)\b([^>]*)(?:>|$)/gi;
const LINK_ADDRESS = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
const LINK_SCHEME = /^(?:https?:\/\/|mailto:)/;

function readLinkAddress(attributes: string): string {
  const [, doubleQuoted, singleQuoted, unquoted] = LINK_ADDRESS.exec(attributes) ?? [];
  return decodeEntities(doubleQuoted ?? singleQuoted ?? unquoted ?? '').trim();
}

/** 链接文字本身就是网址时不必再写一遍 */
function describeLink(labelHtml: string, address: string): string {
  const simplify = (link: string): string => link.trim().toLowerCase().replace(LINK_SCHEME, '').replace(/\/$/, '');
  const label = htmlToPlainText(labelHtml);
  const isWorthwhile = label !== '' && LINK_SCHEME.test(address.toLowerCase()) && simplify(label) !== simplify(address);
  return isWorthwhile ? escapeHtml(` <${address}>`) : '';
}

/** 标出引用的范围，并在链接文字后面补上地址。引用里的链接对方手上已有，不重复列出 */
function markStructure(html: string): string {
  const pieces: string[] = [];
  let lastIndex = 0;
  let quoteDepth = 0;
  let openLink: { address: string; labelStart: number } | null = null;

  for (const match of html.matchAll(QUOTE_AND_LINK_TAGS)) {
    const [tag, slash, tagName = '', attributes = ''] = match;
    const isClosing = slash === '/';
    pieces.push(html.slice(lastIndex, match.index));
    lastIndex = match.index + tag.length;
    if (tagName.toLowerCase() === 'blockquote') {
      quoteDepth = Math.max(0, quoteDepth + (isClosing ? -1 : 1));
      pieces.push(isClosing ? QUOTE_END : QUOTE_START);
      continue;
    }
    if (isClosing && openLink) {
      pieces.push(describeLink(html.slice(openLink.labelStart, match.index), openLink.address));
    }
    openLink = isClosing || quoteDepth > 0 ? null : { address: readLinkAddress(attributes), labelStart: lastIndex };
  }
  pieces.push(html.slice(lastIndex));
  return pieces.join('');
}

function prefixLines(text: string, quoteDepth: number): string {
  if (quoteDepth === 0) {
    return text;
  }
  const marks = '>'.repeat(quoteDepth);
  return text
    .split('\n')
    .map((line) => (line === '' || line.startsWith('>') ? `${marks}${line}` : `${marks} ${line}`))
    .join('\n');
}

/**
 * 外发邮件的纯文本版本，供只显示纯文本的客户端阅读。
 * 引用按惯例逐行加上 "> "，对方的客户端据此识别并折叠往来邮件。
 */
export function buildPlainText(bodyHtml: string): string {
  const markedText = htmlToPlainText(markStructure(bodyHtml.replace(new RegExp(QUOTE_BOUNDARY, 'g'), '')));
  let plainText = '';
  let quoteDepth = 0;
  let previousDepth = 0;
  for (const segment of markedText.split(QUOTE_BOUNDARY)) {
    if (segment === QUOTE_START) {
      quoteDepth += 1;
    } else if (segment === QUOTE_END) {
      quoteDepth = Math.max(0, quoteDepth - 1);
    } else if (segment.trim() !== '') {
      // “某某写道：”与引用紧挨着；引用结束后空一行再接下文
      const gap = quoteDepth > previousDepth ? '\n' : `\n${'>'.repeat(quoteDepth)}\n`;
      plainText += `${plainText ? gap : ''}${prefixLines(segment.trim(), quoteDepth)}`;
      previousDepth = quoteDepth;
    }
  }
  return plainText;
}

/** 只收录邮件正文里真正常见的命名实体，其余原样保留 */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  shy: '',
  zwnj: '',
  zwj: '',
  lrm: '',
  rlm: '',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  lsaquo: '‹',
  rsaquo: '›',
  bull: '•',
  middot: '·',
  times: '×',
  divide: '÷',
  deg: '°',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  sect: '§',
  larr: '←',
  rarr: '→',
  uarr: '↑',
  darr: '↓',
  check: '✓',
  star: '☆',
};

/** 营销邮件用来撑开预览文字的零宽字符 */
const INVISIBLE_CHARACTERS = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

/**
 * 正文来自外部，可能故意写成大量残缺标签。以下规则在找不到结尾时一律匹配到文末，
 * 不会从每个 "<" 重新扫描一遍，处理时间与长度成正比。
 */
const NON_CONTENT_ELEMENTS = /<(style|script|title|template|noscript|svg)\b[\s\S]*?(<\/\1\s*>|$)/gi;
const COMMENTS = /<!--[\s\S]*?(-->|$)/g;
const LINE_BREAKS = /<(br|hr)\b[^>]*(>|$)/gi;
const BLOCK_BOUNDARIES = /<\/?(p|div|tr|table|ul|ol|h[1-6]|blockquote|section|article|header|footer|pre|address|figure|figcaption)\b[^>]*(>|$)/gi;
const LIST_ITEMS = /<li\b[^>]*(>|$)/gi;
const TABLE_CELLS = /<\/(td|th)\s*>/gi;
const REMAINING_TAGS = /<\/?[a-z!][^>]*(>|$)/gi;

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});?/gi, (match, entity: string) => {
    if (!entity.startsWith('#')) {
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    }
    const isHexadecimal = entity[1]?.toLowerCase() === 'x';
    const codePoint = Number.parseInt(entity.slice(isHexadecimal ? 2 : 1), isHexadecimal ? 16 : 10);
    return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';
  });
}

/** 把 HTML 转为保留段落结构的纯文本，用于摘要与搜索索引 */
export function htmlToPlainText(html: string): string {
  const withoutMarkup = html
    .replace(COMMENTS, '')
    .replace(NON_CONTENT_ELEMENTS, '')
    // HTML 源码中的换行只是空白，真正的换行由标签决定
    .replace(/\s+/g, ' ')
    .replace(LINE_BREAKS, '\n')
    .replace(LIST_ITEMS, '\n• ')
    .replace(TABLE_CELLS, ' ')
    .replace(BLOCK_BOUNDARIES, '\n')
    .replace(REMAINING_TAGS, '');
  return decodeEntities(withoutMarkup)
    .replace(INVISIBLE_CHARACTERS, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

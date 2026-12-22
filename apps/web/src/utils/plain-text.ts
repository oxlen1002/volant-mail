const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** 网址到空白、中文标点或成对括号为止；结尾的英文标点通常属于句子而不是网址 */
const LINK_PATTERN = /(https?:\/\/[^\s<>"'，。；！？、（）【】《》“”]+)|((?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+)/gi;
const TRAILING_PUNCTUATION = /(?<![.,;:!?)\]}])[.,;:!?)\]}]+$/;
const QUOTED_LINE = /^\s*(>|＞)/;

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);
}

function linkify(text: string): string {
  let html = '';
  let lastIndex = 0;
  for (const match of text.matchAll(LINK_PATTERN)) {
    const [matchedText, rawUrl] = match;
    const trailing = rawUrl ? (TRAILING_PUNCTUATION.exec(rawUrl)?.[0] ?? '') : '';
    const target = trailing ? matchedText.slice(0, -trailing.length) : matchedText;
    const href = rawUrl ? target : `mailto:${target}`;
    html += `${escapeHtml(text.slice(lastIndex, match.index))}<a href="${escapeHtml(href)}">${escapeHtml(target)}</a>${escapeHtml(trailing)}`;
    lastIndex = match.index + matchedText.length;
  }
  return html + escapeHtml(text.slice(lastIndex));
}

/** 纯文本邮件：保留换行、识别链接，连续的引用行合并成引用块 */
export function renderPlainText(text: string): string {
  const blocks: Array<{ isQuoted: boolean; lines: string[] }> = [];
  for (const line of text.replace(/\r\n?/g, '\n').trimEnd().split('\n')) {
    const isQuoted = QUOTED_LINE.test(line);
    const currentBlock = blocks.at(-1);
    if (currentBlock?.isQuoted === isQuoted) {
      currentBlock.lines.push(line);
    } else {
      blocks.push({ isQuoted, lines: [line] });
    }
  }
  return blocks
    .map(({ isQuoted, lines }) =>
      isQuoted
        ? `<blockquote type="cite" class="plain-text">${linkify(lines.map((line) => line.replace(QUOTED_LINE, '').replace(/^ /, '')).join('\n'))}</blockquote>`
        : `<div class="plain-text">${linkify(lines.join('\n'))}</div>`,
    )
    .join('');
}

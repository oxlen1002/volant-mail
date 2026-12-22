export interface TextSegment {
  text: string;
  isMatch: boolean;
}

/** 与服务端的分词规则一致：引号内的空格不拆分 */
const QUERY_TOKEN = /[^\s"：:]+[:：]"[^"]*"|"[^"]*"|\S+/g;
const TEXT_OPERATOR = /^(?:from|to|subject|发件人|收件人|主题)[:：]/i;
/** `is:unread`、`has:attachment` 只是筛选条件，没有可以高亮的文字 */
const CONDITION_OPERATOR = /^(?:is|has)[:：]/i;

/** 从搜索框内容里取出需要高亮的词；`from:张三` 只取冒号后的部分 */
export function extractKeywords(search: string): string[] {
  return (search.match(QUERY_TOKEN) ?? [])
    .filter((token) => !CONDITION_OPERATOR.test(token))
    .map((token) => token.replace(TEXT_OPERATOR, '').replace(/^"|"$/g, '').trim())
    .filter(Boolean);
}

/** 把文字切成命中与未命中的片段，由组件分别渲染，不需要拼接 HTML */
export function splitByKeywords(text: string, keywords: readonly string[]): TextSegment[] {
  if (keywords.length === 0 || !text) {
    return [{ text, isMatch: false }];
  }
  const pattern = new RegExp(keywords.map((keyword) => keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index), isMatch: false });
    }
    segments.push({ text: match[0], isMatch: true });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), isMatch: false });
  }
  return segments;
}

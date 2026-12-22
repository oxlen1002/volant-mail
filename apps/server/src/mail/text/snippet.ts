import { MAIL_POLICY } from '../../config/mail-policy.ts';

const QUOTED_LINE = /^\s*>/;
/** 回复邮件里引出原文的那一行，之后的内容都是旧邮件 */
const QUOTE_INTRODUCTION =
  /^(on .{5,120} wrote:|在.{4,120}写道[：:]|.{0,80}于.{4,60}写道[：:]|-{2,}\s*(原始邮件|original message|转发邮件|forwarded message).*|_{10,})\s*$/i;
const DECORATIVE_LINE = /^[\s\-_=*#~·•.—–|]+$/;
const LONG_URL = /[<([]?https?:\/\/\S{24,}[>)\]]?/g;

/** 生成列表中的预览文字：优先展示这封信新写的内容，而不是引用的旧邮件 */
export function createSnippet(text: string): string {
  const freshLines: string[] = [];
  const quotedLines: string[] = [];
  let isInsideQuote = false;
  for (const line of text.split('\n')) {
    if (QUOTE_INTRODUCTION.test(line.trim())) {
      isInsideQuote = true;
      continue;
    }
    if (DECORATIVE_LINE.test(line)) {
      continue;
    }
    (isInsideQuote || QUOTED_LINE.test(line) ? quotedLines : freshLines).push(line.replace(/^[\s>]+/, ''));
  }
  const compact = (lines: string[]): string => lines.join(' ').replace(LONG_URL, '').replace(/\s+/g, ' ').trim();
  // 直接转发而没有附言时，展示被转发的内容比空白更有用
  const snippet = compact(freshLines) || compact(quotedLines);
  return Array.from(snippet).slice(0, MAIL_POLICY.snippet.maxLength).join('');
}

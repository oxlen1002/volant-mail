/** 引用段落的开头：中文与英文客户端、网易与 QQ、Outlook，以及几种常见的欧洲语言 */
const QUOTE_INTRODUCTIONS: readonly RegExp[] = [
  /^在.{4,160}写道[:：]$/,
  /^.{0,120}[于於]\s?\d{4}.{4,80}[写寫]道[:：]$/,
  /^On .{6,200} wrote:$/i,
  /^(Le|Am|El|Il|Em) .{8,200}(a écrit|schrieb.{0,80}|escribió|ha scritto|escreveu)\s?:$/i,
  /^-{2,}\s*(original message|forwarded message|original|原始邮件|原邮件|回复的原邮件|转发的邮件|转发邮件信息)\s*-{2,}$/i,
];

const HEADER_START = /^(from|发件人|寄件者)\s*[:：]/i;
const HEADER_FOLLOW_UP = /^(sent|date|to|subject|发送时间|日期|收件人|主题|時間|主旨)\s*[:：]/i;
/** 发件人一行之后，几行之内必须出现日期或主题，才能确定是引用的信头 */
const HEADER_LOOKAHEAD_LINES = 4;
const QUOTED_LINE = /^>/;

function isQuoteStart(lines: readonly string[], index: number): boolean {
  const line = lines[index] ?? '';
  const nextLine = lines[index + 1] ?? '';
  // 较长的“某人写道”会被折成两行
  const isIntroduction = QUOTE_INTRODUCTIONS.some((pattern) => pattern.test(line) || pattern.test(`${line} ${nextLine}`));
  const isHeaderBlock =
    HEADER_START.test(line) &&
    lines.slice(index + 1, index + 1 + HEADER_LOOKAHEAD_LINES).some((candidate) => HEADER_FOLLOW_UP.test(candidate));
  const isQuotedBlock = QUOTED_LINE.test(line) && QUOTED_LINE.test(nextLine);
  return isIntroduction || isHeaderBlock || isQuotedBlock;
}

/** 去掉正文后面附带的历史邮件，只留下这一封新写的内容；整封都是引用（例如直接转发）时原样返回 */
export function stripQuotedHistory(text: string): string {
  const lines = text.split('\n').map((line) => line.trim());
  const quoteIndex = lines.findIndex((_, index) => isQuoteStart(lines, index));
  if (quoteIndex < 0) {
    return text;
  }
  return lines.slice(0, quoteIndex).join('\n').trim() || text;
}

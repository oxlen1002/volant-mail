import { TextDecoder } from 'node:util';

const DEFAULT_CHARSET = 'utf-8';

/** 邮件里常见但 WHATWG 编码标准不认识、或标注范围偏小的字符集名称 */
const CHARSET_ALIASES: Record<string, string> = {
  // 国内邮件普遍声明 gb2312 却使用 GBK/GB18030 的字符，按超集解码才不会出现缺字
  gb2312: 'gb18030',
  gbk: 'gb18030',
  cp936: 'gb18030',
  ms936: 'gb18030',
  'gb_2312-80': 'gb18030',
  'x-gbk': 'gb18030',
  cp950: 'big5',
  'x-big5': 'big5',
  cp932: 'shift_jis',
  ms932: 'shift_jis',
  cp949: 'euc-kr',
  cp1252: 'windows-1252',
  'us-ascii': 'utf-8',
  ascii: 'utf-8',
  utf8: 'utf-8',
  unicode: 'utf-8',
  'unknown-8bit': 'utf-8',
  'x-unknown': 'utf-8',
  'iso-8859-8-i': 'iso-8859-8',
};

function createDecoder(charset: string, isFatal: boolean): TextDecoder | null {
  const normalizedCharset = charset.trim().toLowerCase().replace(/^["']|["']$/g, '');
  try {
    return new TextDecoder(CHARSET_ALIASES[normalizedCharset] ?? normalizedCharset, { fatal: isFatal });
  } catch {
    return null;
  }
}

function tryStrictDecode(content: Uint8Array, charset: string): string | null {
  try {
    return createDecoder(charset, true)?.decode(content) ?? null;
  } catch {
    return null;
  }
}

/** 从 HTML 头部读取声明的编码，用于邮件头没有标注字符集的情况 */
export function sniffHtmlCharset(content: Uint8Array): string | null {
  const head = Buffer.from(content.subarray(0, 2048)).toString('latin1');
  return /<meta[^>]+charset\s*=\s*["']?\s*([\w-]+)/i.exec(head)?.[1] ?? null;
}

export function decodeCharset(content: Uint8Array, declaredCharset: string): string {
  if (declaredCharset) {
    const decoder = createDecoder(declaredCharset, false);
    if (decoder) {
      return decoder.decode(content);
    }
  }
  // 没有声明时先严格按 UTF-8 尝试，失败再按国内最常见的 GB18030 解码
  return (
    tryStrictDecode(content, DEFAULT_CHARSET) ??
    tryStrictDecode(content, 'gb18030') ??
    new TextDecoder(DEFAULT_CHARSET).decode(content)
  );
}

function decodeQuotedPrintable(content: Uint8Array): Buffer {
  const source = Buffer.from(content).toString('latin1').replace(/[ \t]+(?=\r?\n|$)/g, '').replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const character = source.charCodeAt(index);
    const hexadecimal = character === 0x3d ? source.slice(index + 1, index + 3) : '';
    if (/^[0-9A-Fa-f]{2}$/.test(hexadecimal)) {
      bytes.push(Number.parseInt(hexadecimal, 16));
      index += 2;
    } else if (character !== 0x3d || index + 3 <= source.length) {
      // 部分抓取时末尾可能只剩半个转义序列，直接丢弃
      bytes.push(character);
    }
  }
  return Buffer.from(bytes);
}

/** 解除传输编码；输入允许是被截断的前半段 */
export function decodeTransferEncoding(content: Uint8Array, encoding: string): Buffer {
  switch (encoding.trim().toLowerCase()) {
    case 'base64':
      return Buffer.from(Buffer.from(content).toString('latin1'), 'base64');
    case 'quoted-printable':
      return decodeQuotedPrintable(content);
    default:
      return Buffer.from(content);
  }
}

interface FlowedLine {
  quoteDepth: number;
  content: string;
}

/** 还原 format=flowed 的软换行（RFC 3676），否则长段落会在 72 列处硬折行 */
export function unwrapFlowedText(text: string, isDelSp: boolean): string {
  const lines: FlowedLine[] = [];
  let isContinuation = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const quoteDepth = /^>*/.exec(rawLine)?.[0].length ?? 0;
    const content = rawLine.slice(quoteDepth).replace(/^ /, '');
    const isSoftBreak = content.endsWith(' ') && content !== '-- ';
    const segment = isSoftBreak && isDelSp ? content.slice(0, -1) : content;
    const previousLine = lines.at(-1);
    if (isContinuation && previousLine?.quoteDepth === quoteDepth) {
      previousLine.content += segment;
    } else {
      lines.push({ quoteDepth, content: segment });
    }
    isContinuation = isSoftBreak;
  }
  return lines
    .map(({ quoteDepth, content }) => (quoteDepth > 0 ? `${'>'.repeat(quoteDepth)} ${content}` : content))
    .join('\n');
}

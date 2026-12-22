const LATIN_OR_DIGIT = /[a-z0-9]/i;

/** 拼接中西文时在相接处补一个空格，例如“更换 App Password”；中文之间不加 */
export function joinWithSpacing(...parts: readonly string[]): string {
  let text = '';
  for (const part of parts) {
    const isBoundary = text !== '' && part !== '' && LATIN_OR_DIGIT.test(text.at(-1) ?? '') !== LATIN_OR_DIGIT.test(part[0] ?? '');
    text += isBoundary ? ` ${part}` : part;
  }
  return text;
}

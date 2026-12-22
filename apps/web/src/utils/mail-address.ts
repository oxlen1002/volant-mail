import type { MailAddress } from '@volant/shared/contracts';

const ADDRESS_PATTERN = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+$/;
const ENTRY_SEPARATORS = new Set([',', ';', '，', '；', '\n', '\r', '、']);

export function isValidAddress(address: string): boolean {
  return ADDRESS_PATTERN.test(address);
}

export function formatAddress({ name, address }: MailAddress): string {
  return name.trim() ? `${name.trim()} <${address}>` : address;
}

/** 按分隔符切开，但引号与尖括号内部的分隔符属于名字或地址本身 */
function splitEntries(text: string): string[] {
  const entries: string[] = [];
  let entry = '';
  let isInsideQuotes = false;
  let isInsideBrackets = false;
  for (const character of text) {
    if (character === '"') {
      isInsideQuotes = !isInsideQuotes;
    } else if (!isInsideQuotes && (character === '<' || character === '>')) {
      isInsideBrackets = character === '<';
    }
    if (ENTRY_SEPARATORS.has(character) && !isInsideQuotes && !isInsideBrackets) {
      entries.push(entry);
      entry = '';
    } else {
      entry += character;
    }
  }
  return [...entries, entry].map((value) => value.trim()).filter(Boolean);
}

function parseEntry(entry: string): MailAddress[] {
  const bracketed = /^(.*?)<([^<>]*)>$/s.exec(entry);
  if (bracketed) {
    const [, name = '', address = ''] = bracketed;
    return [{ name: name.trim().replace(/^"(.*)"$/s, '$1').replaceAll('\\"', '"').trim(), address: address.trim() }];
  }
  // 用空格隔开的多个地址也很常见；含有名字的写法则整体保留，交给用户检查
  const words = entry.split(/\s+/);
  return words.every(isValidAddress) ? words.map((address) => ({ name: '', address })) : [{ name: '', address: entry }];
}

/** 解析手动输入或粘贴的收件人，支持“张三 <a@b.com>；c@d.com”这类混合写法 */
export function parseAddressList(text: string): MailAddress[] {
  return splitEntries(text).flatMap(parseEntry);
}

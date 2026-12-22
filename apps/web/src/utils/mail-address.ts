import type { MailAddress } from '@volant/shared/contracts';

const ADDRESS_PATTERN = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+$/;
const EMBEDDED_ADDRESS_PATTERN = /[^\s@<>()[\],;:"'“”‘’\\]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/i;
const ENTRY_SEPARATORS = new Set([',', ';', '，', '；', '\n', '\r', '、']);

export function isValidAddress(address: string): boolean {
  return ADDRESS_PATTERN.test(address);
}

export function getLocalPart(address: string): string {
  const separatorIndex = address.lastIndexOf('@');
  return separatorIndex < 0 ? address : address.slice(0, separatorIndex);
}

/**
 * 冒名检查：显示名称里写着一个邮箱地址，实际发件地址却是另一个。
 * 正规邮件不会这样写，是钓鱼邮件最常用的伪装手法之一。
 */
export function findClaimedAddress({ name, address }: MailAddress): string | null {
  const claimedAddress = EMBEDDED_ADDRESS_PATTERN.exec(name)?.[0];
  return claimedAddress && !isSameAddress(claimedAddress, address) ? claimedAddress : null;
}

/** 界面上称呼对方的方式：优先用名字；没有名字，或名字里冒写着别人的地址时，用真实地址 */
export function getDisplayName(contact: MailAddress): string {
  const name = contact.name.trim();
  return name && !findClaimedAddress(contact) ? name : contact.address;
}

/** 空间有限时使用的短称呼 */
export function getShortName(contact: MailAddress): string {
  return contact.name.trim() ? getDisplayName(contact) : getLocalPart(contact.address);
}

export function formatAddress({ name, address }: MailAddress): string {
  return name.trim() ? `${name.trim()} <${address}>` : address;
}

export function isSameAddress(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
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

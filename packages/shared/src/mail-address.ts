import type { MailAddress } from './contracts/common.ts';

const EMBEDDED_ADDRESS_PATTERN = /[^\s@<>()[\],;:"'“”‘’\\]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/i;

export function isSameAddress(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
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

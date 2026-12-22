const GMAIL_DOMAINS: ReadonlySet<string> = new Set(['gmail.com', 'googlemail.com']);

/** Gmail 忽略 @ 前的点号与加号之后的内容，googlemail.com 与 gmail.com 也是同一个邮箱 */
function normalizeAddress(address: string): string {
  const normalizedAddress = address.trim().toLowerCase();
  const separatorIndex = normalizedAddress.lastIndexOf('@');
  const localPart = normalizedAddress.slice(0, separatorIndex);
  const domain = normalizedAddress.slice(separatorIndex + 1);
  return GMAIL_DOMAINS.has(domain) ? `${localPart.replace(/\+.*$/, '').replaceAll('.', '')}@gmail.com` : normalizedAddress;
}

/** 两个写法是否指向同一个邮箱 */
export function isSameMailbox(left: string, right: string): boolean {
  return normalizeAddress(left) === normalizeAddress(right);
}

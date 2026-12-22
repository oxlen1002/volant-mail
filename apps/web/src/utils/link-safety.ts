/** 链接文字里看起来像网址的部分，例如“www.icbc.com.cn/login” */
const URL_LIKE_TEXT = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#]\S*)?$/i;

/** 这些后缀之前还要多保留一级，才是真正可以注册的域名 */
const SECOND_LEVEL_SUFFIXES = new Set(['com', 'net', 'org', 'gov', 'edu', 'ac', 'co', 'or', 'ne', 'go']);

/** 近似计算可注册域名，用来判断两个网址是否属于同一个所有者 */
export function getRegistrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  const isCountrySuffix = labels.length > 2 && labels.at(-1)?.length === 2 && SECOND_LEVEL_SUFFIXES.has(labels.at(-2) ?? '');
  return labels.slice(isCountrySuffix ? -3 : -2).join('.');
}

export interface LinkInspection {
  url: string;
  host: string;
  /** 文字声称的域名；与真实域名不属于同一个所有者时才有值 */
  claimedHost: string | null;
}

/** 检查链接的真实去向。只处理网页链接，其他协议返回 null */
export function inspectLink(href: string, visibleText: string): LinkInspection | null {
  const url = URL.parse(href);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    return null;
  }
  const claimedHost = URL_LIKE_TEXT.exec(visibleText.trim())?.[1]?.toLowerCase() ?? null;
  const isMismatched = claimedHost !== null && getRegistrableDomain(claimedHost) !== getRegistrableDomain(url.hostname);
  return { url: url.href, host: url.hostname, claimedHost: isMismatched ? claimedHost : null };
}

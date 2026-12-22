const PROXY_URL = /^(?:https?|socks|socks4|socks4a|socks5):\/\/[^\s]+$/;

export const PROXY_URL_HINT = '代理地址需要以 http://、https:// 或 socks5:// 开头';

/** 与 shared/contracts/preference 的校验规则一致 */
export function isProxyUrl(text: string): boolean {
  return PROXY_URL.test(text);
}

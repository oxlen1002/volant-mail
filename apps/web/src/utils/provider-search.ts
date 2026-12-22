import { PROVIDER_CATALOG, type ProviderCategory, type ProviderDefinition, type ProviderId } from '@volant/shared/providers';

/** 用户习惯的叫法，目录里的正式名称不一定包含 */
const PROVIDER_ALIASES: Partial<Record<ProviderId, string>> = {
  gmail: 'google 谷歌',
  qq: '腾讯 tencent foxmail',
  'netease-163': 'netease wangyi 网易',
  'netease-126': 'netease wangyi 网易',
  icloud: 'apple 苹果 me.com mac.com',
  outlook: 'microsoft 微软 office 365 live msn hotmail',
  yahoo: '雅虎',
  yandex: '俄罗斯',
  'tencent-exmail': '微信 企业微信 weixin wecom',
  'aliyun-qiye': 'alibaba 阿里云 钉钉 dingtalk',
  feishu: 'lark 字节 bytedance',
  custom: '自建 imap smtp 自定义',
};

function describeProvider(provider: ProviderDefinition): string {
  const domains = provider.serverProfiles.flatMap((profile) => profile.domains);
  return [provider.name, provider.domainSummary, provider.credentialBadge, PROVIDER_ALIASES[provider.id], ...domains].join(' ').toLowerCase();
}

const SEARCH_TEXTS = new Map(PROVIDER_CATALOG.map((provider) => [provider.id, describeProvider(provider)]));

/** 输入的是邮箱地址时，只用 @ 之后的域名匹配 */
export function matchProviders(keyword: string, category: ProviderCategory | 'all'): Set<ProviderId> {
  const words = keyword.trim().toLowerCase().replace(/^.*@/, '').split(/\s+/).filter(Boolean);
  const matches = PROVIDER_CATALOG.filter((provider) => {
    const searchText = SEARCH_TEXTS.get(provider.id) ?? '';
    return (category === 'all' || provider.category === category) && words.every((word) => searchText.includes(word));
  });
  return new Set(matches.map(({ id }) => id));
}

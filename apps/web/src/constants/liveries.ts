import type { ProviderId } from '@volant/shared/providers';

/**
 * 涂装：像航空公司给飞机上色一样，每家邮箱有自己的机身色与饰带色。
 * 切换到某个邮箱时，侧栏与强调色随之改变，不看文字也知道自己在哪个邮箱里。
 */
export interface Livery {
  /** 机身色，用于大面积底色与主按钮；上面压白字，对比度由单元测试保证 */
  body: string;
  /** 两条饰带的颜色，用于标志、斜纹与点缀 */
  stripes: readonly [string, string];
}

export interface ActiveLivery {
  /** 服务商编号；聚合视图为 house */
  id: ProviderId | 'house';
  livery: Livery;
}

/** 聚合视图使用产品自己的涂装 */
export const HOUSE_LIVERY: Livery = { body: '#1534d1', stripes: ['#ff4b2b', '#ffc933'] };

export const PROVIDER_LIVERIES: Record<ProviderId, Livery> = {
  gmail: { body: '#c22a1a', stripes: ['#ffc933', '#6aa5ff'] },
  qq: { body: '#0b6aae', stripes: ['#ff6a45', '#ffd45c'] },
  'netease-163': { body: '#a3152a', stripes: ['#ff9a5c', '#ffe3cf'] },
  'netease-126': { body: '#12694a', stripes: ['#c6ee68', '#ffd45c'] },
  icloud: { body: '#2a6c9a', stripes: ['#ffd45c', '#c5e6ff'] },
  outlook: { body: '#0d4a96', stripes: ['#5cc3ff', '#ffb52e'] },
  fastmail: { body: '#253166', stripes: ['#ffb950', '#8ca6ff'] },
  yahoo: { body: '#5b1f8a', stripes: ['#ffcf5a', '#ff7dba'] },
  yandex: { body: '#b0220f', stripes: ['#ffcc2e', '#fff0b3'] },
  'tencent-exmail': { body: '#1d5b9b', stripes: ['#ff7a4d', '#a5d8ff'] },
  'aliyun-qiye': { body: '#ad4700', stripes: ['#ffd166', '#ffe9c9'] },
  feishu: { body: '#0b676c', stripes: ['#5ef0d0', '#8fb0ff'] },
  zoho: { body: '#7b5000', stripes: ['#ffd45c', '#ff8a5c'] },
  custom: { body: '#0f5c55', stripes: ['#ffb950', '#ff7a5c'] },
};

export function resolveLivery(providerId: ProviderId | null): ActiveLivery {
  return providerId ? { id: providerId, livery: PROVIDER_LIVERIES[providerId] } : { id: 'house', livery: HOUSE_LIVERY };
}

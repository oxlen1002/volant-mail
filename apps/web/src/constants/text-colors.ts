export interface TextColor {
  label: string;
  /** null 表示不指定颜色，由收件人的客户端决定 */
  color: string | null;
}

/** 写信时可选的文字颜色。在白底上的对比度都不低于 4.5；深色界面里显示为对应的亮色，见 utils/rich-text-colors.ts */
export const TEXT_COLORS: readonly TextColor[] = [
  { label: '默认', color: null },
  { label: '朱砂', color: '#c8392b' },
  { label: '橘黄', color: '#ad5c0e' },
  { label: '竹青', color: '#2e7d4f' },
  { label: '石青', color: '#147a8a' },
  { label: '靛蓝', color: '#2f62b5' },
  { label: '绛紫', color: '#8a4591' },
  { label: '烟灰', color: '#687471' },
];

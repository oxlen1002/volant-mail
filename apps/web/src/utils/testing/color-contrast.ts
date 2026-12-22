/** WCAG 相对亮度；只看颜色本身，忽略八位写法里的透明度 */
export function getLuminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = (hex.slice(1, 7).match(/../g) ?? [])
    .map((pair) => Number.parseInt(pair, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 对比度，正文文字要求不低于 4.5 */
export function getContrast(first: string, second: string): number {
  const [brighter = 0, darker = 0] = [getLuminance(first), getLuminance(second)].toSorted((left, right) => right - left);
  return (brighter + 0.05) / (darker + 0.05);
}

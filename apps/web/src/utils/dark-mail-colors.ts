/**
 * 深色模式下改写邮件自带的配色：亮的底色压暗，暗的文字提亮，本来就适合深色背景的颜色保持不变。
 * 逐个颜色改写而不是给整页加反色滤镜，因此深色设计的邮件、品牌色与图片都不会失真。
 */

type ColorRole = 'surface' | 'text' | 'border';

/** OKLab 色彩空间里的颜色；明度与人眼感受一致，调整后色相不会跑偏 */
interface PerceptualColor {
  lightness: number;
  greenRed: number;
  blueYellow: number;
  alpha: number;
}

/** 深色模式下信纸的底色，与 styles/tokens.css 的 --surface-paper 一致。白底映射到它，邮件就能与阅读区融为一体 */
export const DARK_PAPER_COLOR = '#131726';

/** 浅色文字放在明度不超过该值的底色上仍然清晰，因此这样的底色不需要改动 */
const MAX_READABLE_SURFACE_LIGHTNESS = 0.6;
/** 彩度超过该值才算“有颜色”，低于它的视为白色或灰色的底 */
const TINT_CHROMA = 0.04;
const VIVID_CHROMA = 0.18;
const MAX_SURFACE_CHROMA = 0.13;

/** 商业邮件里常见的颜色名；未收录的名称保持原样 */
const NAMED_COLORS: Readonly<Record<string, string>> = {
  aliceblue: '#f0f8ff', antiquewhite: '#faebd7', aqua: '#00ffff', azure: '#f0ffff', beige: '#f5f5dc', black: '#000000',
  blue: '#0000ff', brown: '#a52a2a', cornsilk: '#fff8dc', crimson: '#dc143c', cyan: '#00ffff', darkblue: '#00008b',
  darkgray: '#a9a9a9', darkgreen: '#006400', darkgrey: '#a9a9a9', darkorange: '#ff8c00', darkred: '#8b0000',
  darkslategray: '#2f4f4f', dimgray: '#696969', dimgrey: '#696969', dodgerblue: '#1e90ff', firebrick: '#b22222',
  floralwhite: '#fffaf0', fuchsia: '#ff00ff', gainsboro: '#dcdcdc', ghostwhite: '#f8f8ff', gold: '#ffd700', gray: '#808080',
  green: '#008000', grey: '#808080', honeydew: '#f0fff0', indigo: '#4b0082', ivory: '#fffff0', khaki: '#f0e68c',
  lavender: '#e6e6fa', lemonchiffon: '#fffacd', lightblue: '#add8e6', lightcyan: '#e0ffff', lightgray: '#d3d3d3',
  lightgreen: '#90ee90', lightgrey: '#d3d3d3', lightyellow: '#ffffe0', lime: '#00ff00', linen: '#faf0e6', magenta: '#ff00ff',
  maroon: '#800000', midnightblue: '#191970', mintcream: '#f5fffa', mistyrose: '#ffe4e1', navy: '#000080', oldlace: '#fdf5e6',
  olive: '#808000', orange: '#ffa500', orangered: '#ff4500', pink: '#ffc0cb', purple: '#800080', red: '#ff0000',
  royalblue: '#4169e1', seashell: '#fff5ee', silver: '#c0c0c0', slategray: '#708090', snow: '#fffafa', steelblue: '#4682b4',
  teal: '#008080', tomato: '#ff6347', wheat: '#f5deb3', white: '#ffffff', whitesmoke: '#f5f5f5', yellow: '#ffff00',
};

// ---------- 颜色解析 ----------

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const mix = (from: number, to: number, ratio: number): number => from + (to - from) * ratio;

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function toGammaEncoded(channel: number): number {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}

function fromRgb(red: number, green: number, blue: number, alpha: number): PerceptualColor {
  const [r, g, b] = [toLinear(red), toLinear(green), toLinear(blue)];
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    lightness: 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    greenRed: 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    blueYellow: 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
    alpha,
  };
}

function toHex({ lightness, greenRed, blueYellow, alpha }: PerceptualColor): string {
  const long = (lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow) ** 3;
  const medium = (lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow) ** 3;
  const short = (lightness - 0.0894841775 * greenRed - 1.291485548 * blueYellow) ** 3;
  const channels = [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ].map((channel) => toGammaEncoded(clamp(channel, 0, 1)));
  return `#${[...channels, ...(alpha < 1 ? [alpha] : [])].map((channel) => Math.round(channel * 255).toString(16).padStart(2, '0')).join('')}`;
}

function parseHex(digits: string): PerceptualColor | null {
  const isShort = digits.length === 3 || digits.length === 4;
  if (!isShort && digits.length !== 6 && digits.length !== 8) {
    return null;
  }
  const full = isShort ? [...digits].map((digit) => digit + digit).join('') : digits;
  const [red = 0, green = 0, blue = 0, alpha = 1] = (full.match(/../g) ?? []).map((pair) => Number.parseInt(pair, 16) / 255);
  return fromRgb(red, green, blue, alpha);
}

function hslToRgb(hue: number, saturation: number, lightness: number): [red: number, green: number, blue: number] {
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  const getChannel = (offset: number): number => {
    const sector = (offset + hue / 30) % 12;
    return lightness - amplitude * Math.max(-1, Math.min(sector - 3, 9 - sector, 1));
  };
  return [getChannel(0), getChannel(8), getChannel(4)];
}

function parseFunction(name: string, argumentText: string): PerceptualColor | null {
  const values = [...argumentText.matchAll(/(-?[\d.]+)(%?)/g)].map(([, digits, unit]) => ({ value: Number(digits), isPercent: unit === '%' }));
  const [first, second, third, fourth] = values;
  if (!first || !second || !third) {
    return null;
  }
  const alpha = fourth ? clamp(fourth.isPercent ? fourth.value / 100 : fourth.value, 0, 1) : 1;
  if (name.startsWith('hsl')) {
    return fromRgb(...hslToRgb(((first.value % 360) + 360) % 360, clamp(second.value / 100, 0, 1), clamp(third.value / 100, 0, 1)), alpha);
  }
  const [red, green, blue] = [first, second, third].map(({ value, isPercent }) => clamp(value / (isPercent ? 100 : 255), 0, 1)) as [number, number, number];
  return fromRgb(red, green, blue, alpha);
}

function parseColor(token: string): PerceptualColor | null {
  const text = (NAMED_COLORS[token.toLowerCase()] ?? token).toLowerCase();
  if (text.startsWith('#')) {
    return parseHex(text.slice(1));
  }
  const functionMatch = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(text);
  return functionMatch ? parseFunction(functionMatch[1]!, functionMatch[2]!) : null;
}

// ---------- 改写规则 ----------

const PAPER = parseColor(DARK_PAPER_COLOR)!;
/** 信纸已经很深，浅灰底没有更暗的余地，于是反过来比信纸亮一些，仍能看出分区 */
const SURFACE_LIFT_RATIO = 0.6;

const getChroma = ({ greenRed, blueYellow }: PerceptualColor): number => Math.hypot(greenRed, blueYellow);

function withLightness(color: PerceptualColor, lightness: number, chromaRatio: number): PerceptualColor {
  return { ...color, lightness, greenRed: color.greenRed * chromaRatio, blueYellow: color.blueYellow * chromaRatio };
}

/** 白底压成信纸的颜色，越灰的底比信纸越亮；鲜艳的品牌色只压到能衬住浅色文字为止 */
function darkenSurface(color: PerceptualColor): PerceptualColor {
  if (color.lightness <= MAX_READABLE_SURFACE_LIGHTNESS) {
    return color;
  }
  const chroma = getChroma(color);
  const vividness = clamp((chroma - TINT_CHROMA) / (VIVID_CHROMA - TINT_CHROMA), 0, 1);
  const neutralLightness = color.lightness >= 0.8 ? PAPER.lightness + (1 - color.lightness) * SURFACE_LIFT_RATIO : 0.4;
  const darkened = withLightness(color, mix(neutralLightness, MAX_READABLE_SURFACE_LIGHTNESS - 0.01, vividness), Math.min(1, MAX_SURFACE_CHROMA / Math.max(chroma, 0.001)));
  // 叠加信纸本身的一点蓝色，纯白才会与信纸完全同色
  const paperShare = 1 - vividness;
  return {
    ...darkened,
    greenRed: darkened.greenRed + PAPER.greenRed * paperShare,
    blueYellow: darkened.blueYellow + PAPER.blueYellow * paperShare,
  };
}

/** 原文越深，结果越亮，因此正文、次要文字之间的主次关系保持不变 */
function lightenText(color: PerceptualColor): PerceptualColor {
  const lightness = 0.95 - 0.36 * color.lightness;
  return lightness <= color.lightness ? color : withLightness(color, lightness, 0.75);
}

/** 分隔线只需要隐约可见：太亮的压暗，太暗的提亮 */
function softenBorder(color: PerceptualColor): PerceptualColor {
  return withLightness(color, color.lightness > 0.6 ? 0.36 : Math.max(color.lightness, 0.42), 0.8);
}

const CONVERTERS: Record<ColorRole, (color: PerceptualColor) => PerceptualColor> = {
  surface: darkenSurface,
  text: lightenText,
  border: softenBorder,
};

const convertedColors = new Map<string, string>();
const MAX_CACHED_COLORS = 2_000;

/** 不是颜色的内容原样返回 */
export function toDarkColor(token: string, role: ColorRole): string {
  const cacheKey = `${role} ${token}`;
  const cachedColor = convertedColors.get(cacheKey);
  if (cachedColor !== undefined) {
    return cachedColor;
  }
  const color = parseColor(token);
  const convertedColor = color ? CONVERTERS[role](color) : null;
  const result = convertedColor && convertedColor !== color ? toHex(convertedColor) : token;
  if (convertedColors.size >= MAX_CACHED_COLORS) {
    convertedColors.clear();
  }
  convertedColors.set(cacheKey, result);
  return result;
}

// ---------- 样式文本 ----------

/** 只匹配声明开头的属性名，选择器里的文字不会被误改；url() 可能包含分号，需要整体跳过 */
const COLOR_DECLARATION =
  /((?:^|[{;]|\*\/)\s*)(background(?:-color|-image)?|color|-webkit-text-fill-color|text-decoration(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline))?(?:-color)?|outline(?:-color)?)(\s*:\s*)((?:url\([^)]*(?:\)|$)|[^;{}])+)/gi;
const COLOR_TOKEN = /url\([^)]*(?:\)|$)|#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^()]*\)|(?<![-\w#.])[a-z]+(?![-\w(])/gi;

function getRole(property: string): ColorRole {
  if (/^background/i.test(property)) {
    return 'surface';
  }
  return /^(?:border|outline)/i.test(property) ? 'border' : 'text';
}

/** 同时适用于 style 属性与整段样式表 */
export function darkenStyleText(css: string): string {
  return css.replace(COLOR_DECLARATION, (_match, lead: string, property: string, separator: string, value: string) => {
    const role = getRole(property);
    const convertedValue = value.replace(COLOR_TOKEN, (token) => (/^url\(/i.test(token) ? token : toDarkColor(token, role)));
    return [lead, property, separator, convertedValue].join('');
  });
}

const COLOR_ATTRIBUTES: ReadonlyArray<{ name: string; role: ColorRole }> = [
  { name: 'bgcolor', role: 'surface' },
  { name: 'color', role: 'text' },
  { name: 'bordercolor', role: 'border' },
];

/** 旧式颜色属性允许省略井号 */
function darkenAttribute(value: string, role: ColorRole): string {
  const token = value.trim();
  return toDarkColor(/^(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(token) && !NAMED_COLORS[token.toLowerCase()] ? `#${token}` : token, role);
}

/** 就地改写已经净化过的正文 */
export function darkenMail(styles: readonly HTMLStyleElement[], body: HTMLElement): void {
  for (const style of styles) {
    style.textContent = darkenStyleText(style.textContent ?? '');
  }
  for (const element of [body, ...body.querySelectorAll('[style]')]) {
    const style = element.getAttribute('style');
    if (style) {
      element.setAttribute('style', darkenStyleText(style));
    }
  }
  for (const { name, role } of COLOR_ATTRIBUTES) {
    for (const element of [body, ...body.querySelectorAll(`[${name}]`)]) {
      const value = element.getAttribute(name);
      if (value) {
        element.setAttribute(name, darkenAttribute(value, role));
      }
    }
  }
}

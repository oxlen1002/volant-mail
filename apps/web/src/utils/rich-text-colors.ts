import { TEXT_COLORS } from '../constants/text-colors.ts';
import { toDarkColor } from './dark-mail-colors.ts';

/** 调色板颜色在界面上的显示色。寄出的内容始终保存原色 */
export function getDisplayColor(color: string | null, isDark: boolean): string {
  if (color === null) {
    return 'var(--text-primary)';
  }
  return isDark ? toDarkColor(color, 'text') : color;
}

function createDarkPaletteRules(): string {
  return TEXT_COLORS.flatMap(({ color }) =>
    color === null ? [] : [`.rich-text.is-dark .color[style*="${color}"]{color:${getDisplayColor(color, true)}!important}`],
  ).join('\n');
}

/** 规则由调色板生成，避免在样式表里重复写一遍颜色 */
export function installRichTextColors(): void {
  const styleSheet = new CSSStyleSheet();
  styleSheet.replaceSync(createDarkPaletteRules());
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, styleSheet];
}

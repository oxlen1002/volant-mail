import { readFileSync } from 'node:fs';

const TOKENS_CSS = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');

/** 读取 tokens.css 里以 light-dark(#…, #…) 写成的颜色，让脚本里的同名常量不会与样式表脱节 */
export function readColorToken(name: string): { light: string; dark: string } {
  const [, light, dark] = new RegExp(`${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`, 'i').exec(TOKENS_CSS) ?? [];
  if (!light || !dark) {
    throw new Error(`tokens.css 里没有找到颜色 ${name}`);
  }
  return { light, dark };
}

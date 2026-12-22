import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TEXT_COLORS } from '../constants/text-colors.ts';
import { getDisplayColor } from './rich-text-colors.ts';
import { getContrast } from './testing/color-contrast.ts';
import { readColorToken } from './testing/design-tokens.ts';

/** 写信窗在两种外观下的底色 */
const SURFACES = readColorToken('--surface-raised');
const MIN_CONTRAST = 4.5;

describe('写信可选的文字颜色', () => {
  it('在浅色与深色界面里都清晰可读', () => {
    for (const { label, color } of TEXT_COLORS) {
      if (color === null) {
        continue;
      }
      const lightContrast = getContrast(getDisplayColor(color, false), SURFACES.light);
      const darkContrast = getContrast(getDisplayColor(color, true), SURFACES.dark);
      assert.ok(lightContrast >= MIN_CONTRAST, `${label} 浅色对比度 ${lightContrast.toFixed(2)}`);
      assert.ok(darkContrast >= MIN_CONTRAST, `${label} 深色对比度 ${darkContrast.toFixed(2)}`);
    }
  });

  it('默认颜色跟随界面文字', () => {
    assert.equal(getDisplayColor(null, true), 'var(--text-primary)');
  });
});

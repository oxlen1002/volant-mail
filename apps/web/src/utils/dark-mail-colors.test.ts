import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DARK_PAPER_COLOR, darkenStyleText, toDarkColor } from './dark-mail-colors.ts';
import { getContrast, getLuminance } from './testing/color-contrast.ts';
import { readColorToken } from './testing/design-tokens.ts';

describe('深色配色改写', () => {
  it('信纸颜色与界面一致', () => {
    assert.equal(DARK_PAPER_COLOR, readColorToken('--surface-paper').dark);
  });

  it('白底与信纸同色，灰底依次更亮，仍能看出分区', () => {
    assert.equal(toDarkColor('#fff', 'surface'), DARK_PAPER_COLOR);
    assert.equal(toDarkColor('white', 'surface'), DARK_PAPER_COLOR);
    assert.equal(toDarkColor('rgb(255, 255, 255)', 'surface'), DARK_PAPER_COLOR);
    const luminances = ['#ffffff', '#f5f5f5', '#e8e8e8', '#cccccc'].map((color) => getLuminance(toDarkColor(color, 'surface')));
    assert.deepEqual(luminances, luminances.toSorted((left, right) => left - right));
    assert.equal(new Set(luminances).size, luminances.length);
  });

  it('本来就适合深色背景的颜色保持不变', () => {
    assert.equal(toDarkColor('#0f172a', 'surface'), '#0f172a');
    assert.equal(toDarkColor('#1a73e8', 'surface'), '#1a73e8');
    assert.equal(toDarkColor('#e2e8f0', 'text'), '#e2e8f0');
  });

  it('常见正文颜色在信纸上都有足够的对比度，并保持主次关系', () => {
    const [body, secondary, link] = ['#333', '#666', '#0066cc'].map((color) => toDarkColor(color, 'text')) as [string, string, string];
    for (const color of [body, secondary, link]) {
      assert.ok(getContrast(color, DARK_PAPER_COLOR) >= 4.5, color);
    }
    assert.ok(getLuminance(body) > getLuminance(secondary));
  });

  it('浅色文字放在压暗后的鲜艳底色上仍然看得清', () => {
    for (const surface of ['#ffd400', '#ff6600', '#07c160']) {
      assert.ok(getContrast(toDarkColor('#000', 'text'), toDarkColor(surface, 'surface')) >= 3, surface);
    }
  });

  it('保留透明度，兼容各种写法', () => {
    assert.match(toDarkColor('rgba(0, 0, 0, 0.5)', 'text'), /^#[0-9a-f]{6}80$/);
    assert.match(toDarkColor('rgb(0 0 0 / 50%)', 'text'), /^#[0-9a-f]{6}80$/);
    assert.equal(toDarkColor('hsl(0, 0%, 100%)', 'surface'), DARK_PAPER_COLOR);
    assert.equal(toDarkColor('transparent', 'surface'), 'transparent');
    assert.equal(toDarkColor('inherit', 'text'), 'inherit');
  });

  it('按属性区分底色、文字与边框，不改动选择器、地址与其他属性', () => {
    const css = darkenStyleText('a.white:hover{color:#000;background:url(data:image/png;base64,A#fff) #fff;font-family:Black}');
    assert.equal(css, `a.white:hover{color:#eeeeee;background:url(data:image/png;base64,A#fff) ${DARK_PAPER_COLOR};font-family:Black}`);
  });

  it('适用于行内样式与渐变', () => {
    assert.equal(darkenStyleText('background-image:linear-gradient(#fff, #ffffff);'), `background-image:linear-gradient(${DARK_PAPER_COLOR}, ${DARK_PAPER_COLOR});`);
    assert.doesNotMatch(darkenStyleText('border-bottom:1px solid #eee'), /#eee/);
  });
});

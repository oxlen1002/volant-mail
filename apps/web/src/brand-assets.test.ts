import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { PRODUCT_NAME } from '@volant/shared/brand';

/** 静态文件引用不到常量，改名或更换图标时最容易漏掉 */
describe('入口页面里的品牌信息', () => {
  const readPage = (): Promise<string> => readFile(new URL('../index.html', import.meta.url), 'utf8');

  it('页面标题与产品名一致', async () => {
    assert.match(await readPage(), new RegExp(`<title>${PRODUCT_NAME}</title>`));
  });

  it('图标交给构建工具处理，更换之后浏览器不会继续显示缓存里的旧图标', async () => {
    const iconPath = /<link rel="icon" href="([^"]+)"/.exec(await readPage())?.[1];
    assert.match(iconPath ?? '', /^\/src\/assets\//);
  });
});

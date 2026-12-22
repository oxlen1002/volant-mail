import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { PRODUCT_NAME } from '@volant/shared/brand';

/** 静态文件引用不到常量，改名时最容易漏掉 */
describe('静态文件里的产品名', () => {
  const readAsset = (path: string): Promise<string> => readFile(new URL(path, import.meta.url), 'utf8');

  it('页面标题与产品名一致', async () => {
    assert.match(await readAsset('../index.html'), new RegExp(`<title>${PRODUCT_NAME}</title>`));
  });

  it('安装清单与产品名一致', async () => {
    const { name, short_name: shortName } = JSON.parse(await readAsset('../public/manifest.webmanifest')) as Record<string, unknown>;
    assert.deepEqual([name, shortName], [PRODUCT_NAME, PRODUCT_NAME]);
  });
});

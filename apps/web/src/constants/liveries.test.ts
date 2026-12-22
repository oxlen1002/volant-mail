import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getContrast } from '../utils/testing/color-contrast.ts';
import { HOUSE_LIVERY, PROVIDER_LIVERIES } from './liveries.ts';

const MIN_CONTRAST = 4.5;
/** 角标等画在饰带色上的小字，与组件里写的颜色一致 */
const INK_ON_STRIPE = '#10142b';

describe('涂装配色', () => {
  it('每家邮箱的机身色都能衬住白字，第一条饰带都能衬住深色小字', () => {
    for (const [id, { body, stripes }] of Object.entries({ house: HOUSE_LIVERY, ...PROVIDER_LIVERIES })) {
      const bodyContrast = getContrast('#ffffff', body);
      const stripeContrast = getContrast(INK_ON_STRIPE, stripes[0]);
      assert.ok(bodyContrast >= MIN_CONTRAST, `${id} 机身 ${bodyContrast.toFixed(2)}`);
      assert.ok(stripeContrast >= MIN_CONTRAST, `${id} 饰带 ${stripeContrast.toFixed(2)}`);
    }
  });
});

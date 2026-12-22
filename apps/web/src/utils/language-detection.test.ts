import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isLikelyForeign, needsTranslation } from './language-detection.ts';

const ENGLISH_MAIL = 'Hi Lin, thanks for getting back to me so quickly. We would love to have you on stage in Lisbon this spring.';

describe('判断是否需要翻译', () => {
  it('外文需要翻译，已经是目标语言的不需要', () => {
    assert.equal(needsTranslation('We would love to have you on stage.', 'zh-Hans'), true);
    assert.equal(needsTranslation('下周三上午十点，三楼会议室见。', 'zh-Hans'), false);
    assert.equal(needsTranslation('下周三上午十点，三楼会议室见。', 'en'), true);
    assert.equal(needsTranslation('Встреча переносится на пятницу', 'ru'), false);
  });

  it('夹杂英文术语的中文不算外文，夹杂个别汉字的英文算', () => {
    assert.equal(needsTranslation('请在周五前合并 PR，并把 release notes 发给我', 'zh-Hans'), false);
    assert.equal(needsTranslation('Please send the 合同 to our legal team before Friday', 'zh-Hans'), true);
  });

  it('日文含有大量汉字，但不会被当成中文', () => {
    assert.equal(needsTranslation('明日の会議は三階の会議室で行います', 'zh-Hans'), true);
    assert.equal(needsTranslation('明日の会議は三階の会議室で行います', 'ja'), false);
    assert.equal(needsTranslation('明天的会议在三楼会议室举行', 'ja'), true);
    assert.equal(needsTranslation('優の良品，周末特惠进行中', 'zh-Hans'), false);
  });

  it('数字、符号、网址与邮箱地址不需要翻译', () => {
    for (const text of ['¥1,280.00', '2026-12-24 18:00', '→ ★ 100%', 'https://example.com/read?id=42', 'marta@example.com', '👍🎉']) {
      assert.equal(needsTranslation(text, 'zh-Hans'), false, text);
    }
  });

  it('只在有把握时主动建议翻译', () => {
    assert.equal(isLikelyForeign(ENGLISH_MAIL, 'zh-Hans'), true);
    assert.equal(isLikelyForeign('OK, thanks!', 'zh-Hans'), false);
    // 英文与法文都用拉丁字母，分不清时不打扰
    assert.equal(isLikelyForeign(ENGLISH_MAIL, 'fr'), false);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stripQuotedHistory } from '../../src/mail/text/quoted-history.ts';

const NEW_TEXT = '好的，周五见。\n\n林舟';

describe('去除附带的历史邮件', () => {
  const quotedMails: Record<string, string> = {
    中文客户端: '在 2026年12月20日 14:03，周牧 <zhou@sandbox.test> 写道：\n> 周五见？',
    'Gmail 中文': '周牧 <zhou@sandbox.test> 于2026年12月20日周日 14:03写道：\n周五见？',
    'Gmail 英文（折行）': 'On Sun, Dec 20, 2026 at 2:03 PM Zhou Mu\n<zhou@sandbox.test> wrote:\n\nSee you on Friday?',
    'QQ 邮箱': '------------------ 原始邮件 ------------------\n发件人: "周牧"\n周五见？',
    Outlook: '________________________________\n发件人: 周牧\n发送时间: 2026年12月20日\n收件人: 林舟\n主题: 见面',
    德语客户端: 'Am 20.12.2026 um 14:03 schrieb Zhou Mu:\nBis Freitag?',
    只有引用符号: '> 周五见？\n> 老地方。',
  };
  for (const [name, quote] of Object.entries(quotedMails)) {
    it(name, () => {
      assert.equal(stripQuotedHistory(`${NEW_TEXT}\n\n${quote}`).replace(/\n*_{10,}$/, ''), NEW_TEXT);
    });
  }

  it('整封都是引用时原样保留', () => {
    const forwarded = '---------- Forwarded message ----------\nFrom: Zhou\nSubject: Hi\n\n内容';
    assert.equal(stripQuotedHistory(forwarded), forwarded);
  });

  it('正文里提到“写道”或单独一行信头字样时不误删', () => {
    for (const text of ['他在书里写道：山高水长。\n下一段。', '发件人：请填写你的名字\n然后寄出。', '第一行\n> 单独一行引用\n第三行']) {
      assert.equal(stripQuotedHistory(text), text);
    }
  });
});

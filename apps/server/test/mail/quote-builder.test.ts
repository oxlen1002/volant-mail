import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildForwardSubject,
  buildReferences,
  buildReplyBody,
  buildReplySubject,
  collectContentIds,
  extractBodyHtml,
  resolveReplyRecipients,
} from '../../src/mail/outgoing/quote-builder.ts';
import type { MessageRecord } from '../../src/models/message-record.ts';

const OWN_ADDRESS = 'lin@sandbox.test';

function createMessage(changes: Partial<MessageRecord>): MessageRecord {
  return {
    from: { name: '周牧', address: 'zhou@sandbox.test' },
    to: [{ name: '', address: OWN_ADDRESS }],
    cc: [],
    bcc: [],
    replyTo: [],
    subject: '',
    messageIdHeader: '<m@sandbox.test>',
    references: [],
    receivedAt: 0,
    ...changes,
  } as MessageRecord;
}

describe('回复与转发', () => {
  it('主题前缀不重复叠加，兼容中文与其他语言写法', () => {
    assert.equal(buildReplySubject('行程'), 'Re: 行程');
    for (const subject of ['Re: 行程', 'RE:行程', '回复：行程', '答复: 行程', 'AW: Reise']) {
      assert.equal(buildReplySubject(subject), subject);
    }
    assert.equal(buildForwardSubject('Re: 行程'), 'Fwd: Re: 行程');
    assert.equal(buildForwardSubject('转发：行程'), '转发：行程');
  });

  it('优先回复到 Reply-To；回复全部时排除自己并去重', () => {
    const message = createMessage({
      replyTo: [{ name: '工单', address: 'ticket@sandbox.test' }],
      to: [{ name: '', address: OWN_ADDRESS.toUpperCase() }, { name: '', address: 'chen@sandbox.test' }],
      cc: [{ name: '', address: 'chen@sandbox.test' }, { name: '', address: 'su@sandbox.test' }],
    });
    assert.deepEqual(resolveReplyRecipients(message, OWN_ADDRESS, false).to.map(({ address }) => address), ['ticket@sandbox.test']);
    const everyone = resolveReplyRecipients(message, OWN_ADDRESS, true);
    assert.deepEqual(everyone.to.map(({ address }) => address), ['ticket@sandbox.test', 'chen@sandbox.test']);
    assert.deepEqual(everyone.cc.map(({ address }) => address), ['su@sandbox.test']);
  });

  it('回复自己发出的邮件时，收件人是原来的收件人', () => {
    const message = createMessage({
      from: { name: '林舟', address: OWN_ADDRESS },
      to: [{ name: '', address: 'zhou@sandbox.test' }],
    });
    assert.deepEqual(resolveReplyRecipients(message, OWN_ADDRESS, false).to.map(({ address }) => address), ['zhou@sandbox.test']);
  });

  it('会话引用过长时保留会话根与最近的部分', () => {
    const references = Array.from({ length: 80 }, (_, index) => `<${index}@sandbox.test>`);
    const result = buildReferences(createMessage({ references, messageIdHeader: '<last@sandbox.test>' }));
    assert.equal(result.length, 50);
    assert.equal(result[0], '<0@sandbox.test>');
    assert.equal(result.at(-1), '<last@sandbox.test>');
  });

  it('引用去掉文档外壳与样式表，发件人姓名会转义', () => {
    const html = '<!DOCTYPE html><html><head><style>*{color:red}</style></head><body class="x"><p>正文</p><script>1</script></body></html>';
    assert.equal(extractBodyHtml({ html, text: null } as never), '<p>正文</p>');
    const message = createMessage({ from: { name: '<img src=x onerror=alert(1)>', address: 'zhou@sandbox.test' } });
    assert.doesNotMatch(buildReplyBody(message, { html: null, text: 'a <b> c' } as never, ''), /<img|<b>/);
  });

  it('识别正文引用的内嵌图片，兼容百分号编码', () => {
    assert.deepEqual(
      [...collectContentIds('<img src="cid:a%40b"><div style="background:url(cid:c@d)">')],
      ['a%40b', 'a@b', 'c@d'],
    );
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MessageStructureObject } from 'imapflow';
import { parseBodyStructure } from '../../src/mail/imap/body-structure.ts';

function leaf(part: string, type: string, extra: Partial<MessageStructureObject> = {}): MessageStructureObject {
  return { part, type, encoding: '7bit', size: 100, ...extra };
}

function multipart(type: string, childNodes: MessageStructureObject[]): MessageStructureObject {
  return { type: `multipart/${type}`, childNodes };
}

const plainText = leaf('1.1', 'text/plain');
const html = leaf('1.2', 'text/html');

describe('解析邮件结构', () => {
  it('纯文本与 HTML 两种表示合成一段正文', () => {
    const { segments, attachments } = parseBodyStructure(multipart('alternative', [plainText, html]));
    assert.deepEqual(segments.map(({ html: htmlPart, text }) => [htmlPart?.part, text?.part]), [['1.2', '1.1']]);
    assert.deepEqual(attachments, []);
  });

  it('正文引用的图片标记为内嵌，其余算作附件', () => {
    const { attachments } = parseBodyStructure(
      multipart('mixed', [
        multipart('related', [html, leaf('1.3', 'image/png', { id: '<logo@mail>', parameters: { name: 'logo.png' } })]),
        leaf('2', 'application/pdf', { disposition: 'attachment', dispositionParameters: { filename: '合同.pdf' } }),
      ]),
    );
    assert.deepEqual(attachments.map(({ fileName, isInline, contentId }) => [fileName, isInline, contentId]), [
      ['logo.png', true, 'logo@mail'],
      ['合同.pdf', false, null],
    ]);
  });

  it('会议邀请的日程只列出一份，优先使用对方附上的文件', () => {
    const calendarAlternative = leaf('1.3', 'text/calendar', { parameters: { method: 'REQUEST' } });
    const body = multipart('alternative', [plainText, html, calendarAlternative]);
    const calendarFile = leaf('2', 'application/ics', { disposition: 'attachment', dispositionParameters: { filename: 'invite.ics' } });

    const withFile = parseBodyStructure(multipart('mixed', [body, calendarFile]));
    assert.deepEqual(withFile.attachments.map(({ fileName, part }) => [fileName, part]), [['invite.ics', '2']]);
    const withoutFile = parseBodyStructure(body);
    assert.deepEqual(withoutFile.attachments.map(({ fileName, part }) => [fileName, part]), [['日程邀请.ics', '1.3']]);
  });

  it('转发的整封邮件作为附件，不把它的正文混进来；数字签名不显示', () => {
    const { segments, attachments } = parseBodyStructure(
      multipart('signed', [
        multipart('mixed', [
          plainText,
          leaf('2', 'message/rfc822', { envelope: { subject: '报价/2026' }, childNodes: [leaf('2.1', 'text/plain')] } as Partial<MessageStructureObject>),
        ]),
        leaf('3', 'application/pkcs7-signature', { dispositionParameters: { filename: 'smime.p7s' } }),
      ]),
    );
    assert.equal(segments.length, 1);
    assert.deepEqual(attachments.map(({ fileName }) => fileName), ['报价_2026.eml']);
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { describeReceivedMails } from '../../src/desktop/desktop-notice.ts';

function createMail(id: number, senderName: string, overrides: Partial<MessageSummaryDto> = {}): MessageSummaryDto {
  return {
    id,
    accountId: 'account',
    folderId: 1,
    folderRole: 'inbox',
    subject: `主题 ${id}`,
    from: { name: senderName, address: `sender-${id}@example.com` },
    to: [],
    snippet: `摘要 ${id}`,
    receivedAt: id,
    sizeBytes: 1,
    isRead: false,
    isStarred: false,
    isAnswered: false,
    isForwarded: false,
    isDraft: false,
    hasAttachments: false,
    ...overrides,
  };
}

describe('新邮件通知的内容', () => {
  it('只有一封时显示发件人、主题与正文开头，点击后打开它', () => {
    assert.deepEqual(describeReceivedMails([createMail(7, '周牧')], 1), { title: '周牧', text: '主题 7\n摘要 7', messageId: 7 });
  });

  it('没有主题、正文或发件人名字时仍然说得清楚', () => {
    const mail = createMail(7, '', { subject: '', snippet: '' });
    assert.deepEqual(describeReceivedMails([mail], 1), { title: 'sender-7', text: '（无主题）', messageId: 7 });
    assert.equal(describeReceivedMails([{ ...mail, from: null }], 1)?.title, '未知发件人');
  });

  it('多封合并成一条，同一位发件人只列一次，点击后打开最新的一封', () => {
    const mails = [createMail(9, '周牧'), createMail(8, '沈青'), createMail(7, '周牧')];
    assert.deepEqual(describeReceivedMails(mails, 3), { title: '3 封新邮件', text: '来自 周牧、沈青', messageId: 9 });
  });

  it('发件人太多，或没有列出全部邮件时注明还有其他人', () => {
    const mails = ['甲', '乙', '丙', '丁'].map((name, index) => createMail(9 - index, name));
    assert.equal(describeReceivedMails(mails, 4)?.text, '来自 甲、乙、丙 等');
    assert.deepEqual(describeReceivedMails(mails.slice(0, 2), 30), { title: '30 封新邮件', text: '来自 甲、乙 等', messageId: 9 });
  });
});

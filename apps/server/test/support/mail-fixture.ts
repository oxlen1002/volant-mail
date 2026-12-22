import MailComposer from 'nodemailer/lib/mail-composer';

export interface MailFixture {
  subject?: string;
  from?: string;
  to?: string;
  cc?: string;
  text?: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string;
  headers?: Record<string, string>;
  attachments?: Array<{ filename?: string; content: string | Buffer; contentType?: string; cid?: string }>;
}

/** 生成符合 MIME 规范的原始邮件，确保测试经过真实的编码与解析路径 */
export function composeRawMail(fixture: MailFixture): Promise<Buffer> {
  return new MailComposer({
    from: '周牧 <zhou@sandbox.test>',
    to: '林舟 <lin@sandbox.test>',
    subject: '测试邮件',
    ...(fixture.html ? {} : { text: '正文' }),
    ...fixture,
  })
    .compile()
    .build();
}

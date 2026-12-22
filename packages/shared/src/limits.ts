/** 前后端共用的上限。独立成文件且不依赖校验库，界面引用时不会增加打包体积 */
export const LIMITS = {
  emailLength: 254,
  displayNameLength: 80,
  credentialLength: 512,
  subjectLength: 998,
  bodyLength: 5_000_000,
  signatureLength: 20_000,
  recipientsPerField: 200,
  messagesPerBatch: 500,
  messagePageSize: 100,
  /** 多数服务商的单封上限在 25–70MB，这里取安全值 */
  attachmentTotalBytes: 25 * 1024 * 1024,
  translationSegments: 1500,
  translationSegmentLength: 8_000,
  /** 整封邮件参与翻译的字数上限，超出的部分保留原文 */
  translationTotalLength: 120_000,
} as const;

import type { AiServiceId } from '@volant/shared/ai';

/** 一个已连接的 AI 服务；密钥另行加密保存，不出现在这里 */
export interface AiConnectionRecord {
  serviceId: AiServiceId;
  baseUrl: string;
  model: string;
  useProxy: boolean;
  isActive: boolean;
  hasKey: boolean;
}

export interface SummaryRecord {
  /** 由邮件内容、语言与提示词版本共同决定，任何一项变化都会重新生成 */
  sourceHash: string;
  messageId: number;
  content: string;
  messageCount: number;
  isTruncated: boolean;
  serviceName: string;
  model: string;
  createdAt: number;
}

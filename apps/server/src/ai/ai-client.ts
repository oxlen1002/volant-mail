import type { AiServiceId } from '@volant/shared/ai';

/** 连接一个 AI 服务所需的全部信息；apiKey 是明文，只在内存里短暂存在 */
export interface AiEndpoint {
  serviceId: AiServiceId;
  baseUrl: string;
  apiKey: string | null;
  model: string;
  proxyUrl: string | null;
}

export interface AiTextRequest {
  system: string;
  prompt: string;
  maxOutputTokens: number;
}

export interface AiTextListener {
  signal: AbortSignal;
  onText: (text: string) => void;
}

export interface AiTextResult {
  /** 达到长度上限而提前结束，末尾的内容可能不完整 */
  isTruncated: boolean;
}

/** 两种协议共同的能力。邮件内容不可信，因此这里不提供任何工具调用，模型只能输出文字 */
export interface AiClient {
  listModels(signal: AbortSignal): Promise<string[]>;
  streamText(request: AiTextRequest, listener: AiTextListener): Promise<AiTextResult>;
}

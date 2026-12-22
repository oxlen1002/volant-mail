import { Type, type Static } from 'typebox';
import { AI_SERVICE_IDS, type AiServiceId } from '../ai/ai-service-catalog.ts';
import { AI_LANGUAGES } from '../ai/languages.ts';
import { LIMITS } from '../limits.ts';
import type { FailureInfo } from './api-envelope.ts';

export const AiServiceParamsSchema = Type.Object({ serviceId: Type.Enum(AI_SERVICE_IDS) });

export const SaveAiConnectionBodySchema = Type.Object({
  /** 密钥只进不出；null 表示沿用已保存的那一个 */
  apiKey: Type.Union([
    Type.String({ minLength: 1, maxLength: LIMITS.credentialLength, pattern: '^[\\x21-\\x7e]+$' }),
    Type.Null(),
  ]),
  baseUrl: Type.String({ minLength: 1, maxLength: 300 }),
  /** null 表示由后端从可用模型里推荐 */
  model: Type.Union([Type.String({ minLength: 1, maxLength: 160 }), Type.Null()]),
  useProxy: Type.Boolean(),
});
export type SaveAiConnectionBody = Static<typeof SaveAiConnectionBodySchema>;

export interface AiConnectionDto {
  serviceId: AiServiceId;
  baseUrl: string;
  model: string;
  useProxy: boolean;
  hasKey: boolean;
}

export interface AiSettingsDto {
  /** 当前使用的服务；为空表示还没有配置 */
  activeServiceId: AiServiceId | null;
  connections: AiConnectionDto[];
}

const AiLanguageSchema = Type.Enum(AI_LANGUAGES);

export const SummarizeMessageBodySchema = Type.Object({
  language: AiLanguageSchema,
  /** 忽略已保存的结果，重新生成 */
  isRefresh: Type.Boolean(),
});
export type SummarizeMessageBody = Static<typeof SummarizeMessageBodySchema>;

/** 流式接口每行返回一个事件；failed 与 completed 之后不会再有内容 */
export type SummaryEvent =
  | {
      type: 'started';
      serviceName: string;
      model: string;
      /** 参与总结的邮件数；往来邮件会一起总结 */
      messageCount: number;
      /** 内容过长，只读了较新的部分 */
      isTruncated: boolean;
    }
  | { type: 'delta'; text: string }
  | { type: 'completed'; createdAt: number }
  | { type: 'failed'; failure: FailureInfo };

export const TranslateMessageBodySchema = Type.Object({
  language: AiLanguageSchema,
  /** 由界面从正文里按段取出，译文按同样的顺序返回 */
  segments: Type.Array(Type.String({ minLength: 1, maxLength: LIMITS.translationSegmentLength }), {
    minItems: 1,
    maxItems: LIMITS.translationSegments,
  }),
});
export type TranslateMessageBody = Static<typeof TranslateMessageBodySchema>;

export type TranslationEvent =
  | { type: 'segment'; index: number; text: string }
  /** missingCount 是模型始终没有译出、保留原文的段数 */
  | { type: 'completed'; missingCount: number }
  | { type: 'failed'; failure: FailureInfo };

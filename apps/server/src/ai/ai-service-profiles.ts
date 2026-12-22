import { getAiService, type AiServiceId } from '@volant/shared/ai';
import { AI_POLICY } from '../config/ai-policy.ts';

/** 附加到请求体的字段 */
export type RequestVariant = Readonly<Record<string, unknown>>;

export interface AiServiceProfile {
  /** 从实时模型列表里挑选推荐模型，靠前的优先；总结与翻译不需要旗舰模型，偏向又快又便宜的型号 */
  preferredModels: readonly RegExp[];
  /**
   * 让模型跳过或缩短思考的写法。各家字段不同，同一家的不同代模型也不同，
   * 因此依次尝试；被服务拒绝后换下一种，全部不行就不带附加字段。
   */
  thinkingVariants: readonly RequestVariant[];
  tokenLimitField: 'max_tokens' | 'max_completion_tokens';
  maxInputLength: number;
  concurrency: number;
}

const DISABLED_THINKING: RequestVariant = { thinking: { type: 'disabled' } };
const LOW_REASONING: RequestVariant = { reasoning_effort: 'low' };

const CLOUD_PROFILE: AiServiceProfile = {
  preferredModels: [],
  thinkingVariants: [],
  tokenLimitField: 'max_tokens',
  maxInputLength: AI_POLICY.maxInputLength.cloud,
  concurrency: AI_POLICY.translation.concurrency.cloud,
};

const LOCAL_PROFILE: AiServiceProfile = {
  ...CLOUD_PROFILE,
  maxInputLength: AI_POLICY.maxInputLength.local,
  concurrency: AI_POLICY.translation.concurrency.local,
};

const PROFILE_OVERRIDES: Partial<Record<AiServiceId, Partial<AiServiceProfile>>> = {
  deepseek: {
    preferredModels: [/flash/, /chat/],
    thinkingVariants: [DISABLED_THINKING],
  },
  qwen: {
    preferredModels: [/^qwen-plus$/, /^qwen[\d.]*-plus$/, /^qwen[\d.]*-flash$/],
    thinkingVariants: [{ enable_thinking: false }],
  },
  kimi: {
    preferredModels: [/^kimi-k[\d.]+-pro$/, /^kimi-k[\d.]+$/, /^kimi-/],
    thinkingVariants: [LOW_REASONING],
  },
  zhipu: {
    preferredModels: [/^glm-[\d.]+-flash$/, /^glm-[\d.]+$/],
    thinkingVariants: [DISABLED_THINKING, LOW_REASONING],
  },
  doubao: {
    preferredModels: [/^doubao-seed-.*turbo/, /^doubao-seed-.*(lite|flash)/, /^doubao-seed-/],
    thinkingVariants: [DISABLED_THINKING],
  },
  siliconflow: {
    preferredModels: [/^deepseek-ai\/DeepSeek-V[\d.]+-Flash$/i, /^deepseek-ai\/DeepSeek-V[\d.]+$/i, /^Qwen\/Qwen[\d.]+-\d+B$/i],
    thinkingVariants: [{ enable_thinking: false }],
  },
  claude: {
    preferredModels: [/^claude-opus-5-6$/, /^claude-opus-/, /^claude-/],
  },
  openai: {
    preferredModels: [/^gpt-[\d.]+-terra$/, /^gpt-[\d.]+-luna$/, /^gpt-[\d.]+-mini$/, /^gpt-[\d.]+$/],
    thinkingVariants: [{ reasoning_effort: 'none' }, LOW_REASONING],
    tokenLimitField: 'max_completion_tokens',
  },
  gemini: {
    preferredModels: [/gemini-helium$/, /gemini-[\d.]+-flash$/, /gemini-.*flash/],
    thinkingVariants: [{ reasoning_effort: 'minimal' }, LOW_REASONING],
  },
  openrouter: {
    preferredModels: [/deepseek\/.*flash$/, /google\/gemini-.*flash$/, /qwen\/.*plus$/],
    thinkingVariants: [{ reasoning: { enabled: false } }, { reasoning: { effort: 'low' } }],
  },
  ollama: {
    thinkingVariants: [{ reasoning_effort: 'none' }],
  },
};

export function getAiServiceProfile(serviceId: AiServiceId): AiServiceProfile {
  const baseProfile = getAiService(serviceId).region === 'local' ? LOCAL_PROFILE : CLOUD_PROFILE;
  return { ...baseProfile, ...PROFILE_OVERRIDES[serviceId] };
}

/** 列表里混有向量、语音、绘图等模型，不能用来处理文字 */
const NON_TEXT_MODEL =
  /embed|rerank|tts|whisper|audio|speech|realtime|asr|transcri|voice|image|imagen|dall-e|video|sora|veo|wanx?[\d.-]|ocr|moderation|guard|safety|babbage|davinci/i;

const versionCollator = new Intl.Collator('en', { numeric: true });

/** 版本号大的排在前面 */
export function selectTextModels(models: readonly string[]): string[] {
  return [...new Set(models)]
    .filter((model) => !NON_TEXT_MODEL.test(model))
    .sort((left, right) => versionCollator.compare(right, left));
}

/** textModels 需已按版本从新到旧排列；没有命中任何偏好时取第一个 */
export function recommendModel(serviceId: AiServiceId, textModels: readonly string[]): string | null {
  for (const pattern of getAiServiceProfile(serviceId).preferredModels) {
    const model = textModels.find((candidate) => pattern.test(candidate));
    if (model) {
      return model;
    }
  }
  return textModels[0] ?? null;
}

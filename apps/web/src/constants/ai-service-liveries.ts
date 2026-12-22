import type { AiServiceId } from '@volant/shared/ai';

interface AiServiceLivery {
  /** 写在机尾上的两字代号，仿照航空公司代码 */
  code: string;
  body: string;
  stripe: string;
}

/** 每家 AI 服务一副机尾涂装。配色为本项目自行设计，不使用各家的商标图形 */
export const AI_SERVICE_LIVERIES: Readonly<Record<AiServiceId, AiServiceLivery>> = {
  deepseek: { code: 'DS', body: '#3d5afe', stripe: '#b3c0ff' },
  qwen: { code: 'QW', body: '#6340e8', stripe: '#3fd9ff' },
  kimi: { code: 'KM', body: '#15181f', stripe: '#4f8bff' },
  zhipu: { code: 'GL', body: '#0b3fb8', stripe: '#5ee0c1' },
  doubao: { code: 'DB', body: '#0c7f92', stripe: '#ffd166' },
  siliconflow: { code: 'SF', body: '#8a2be2', stripe: '#ffb3f5' },
  claude: { code: 'CL', body: '#b8542f', stripe: '#ffdcc7' },
  openai: { code: 'OA', body: '#0b6e54', stripe: '#c9f3e4' },
  gemini: { code: 'GM', body: '#1a66d6', stripe: '#ffc933' },
  openrouter: { code: 'OR', body: '#44506b', stripe: '#94e2ff' },
  ollama: { code: 'OL', body: '#2a2d33', stripe: '#f2f2ee' },
  lmstudio: { code: 'LM', body: '#3a37b5', stripe: '#ff8f78' },
  custom: { code: '＋', body: '#59637f', stripe: '#d5dbec' },
};

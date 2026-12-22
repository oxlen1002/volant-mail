export const AI_SERVICE_IDS = [
  'deepseek',
  'qwen',
  'kimi',
  'zhipu',
  'doubao',
  'siliconflow',
  'claude',
  'openai',
  'gemini',
  'openrouter',
  'ollama',
  'lmstudio',
  'custom',
] as const;

export type AiServiceId = (typeof AI_SERVICE_IDS)[number];

export type AiProtocol = 'openai-compatible' | 'anthropic';

/** 决定分组，以及是否提醒用户“可能需要代理” */
export type AiServiceRegion = 'mainland' | 'overseas' | 'local' | 'custom';

export interface AiServiceDefinition {
  id: AiServiceId;
  name: string;
  /** 帮助用户挑选的一句话说明 */
  note: string;
  region: AiServiceRegion;
  protocol: AiProtocol;
  /** 自定义服务没有默认地址，由用户填写 */
  baseUrl: string;
  /** 取不到模型列表时的预填值；为空表示必须从列表里选或手动填写 */
  defaultModel: string;
  requiresKey: boolean;
  /** 获取 API Key 的页面；本机模型则是下载页 */
  setupUrl: string | null;
}

/**
 * AI 服务目录。除 Claude 使用官方协议外，其余都提供 OpenAI 兼容接口。
 * 模型更替很快，这里的 defaultModel 只是兜底，实际推荐由后端根据账号可用的模型列表给出。
 */
export const AI_SERVICE_CATALOG: readonly AiServiceDefinition[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    note: '国内直连，价格低',
    region: 'mainland',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    requiresKey: true,
    setupUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'qwen',
    name: '通义千问',
    note: '阿里云百炼',
    region: 'mainland',
    protocol: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    requiresKey: true,
    setupUrl: 'https://bailian.console.aliyun.com/?tab=model#/api-key',
  },
  {
    id: 'kimi',
    name: 'Kimi',
    note: '月之暗面',
    region: 'mainland',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k3.1-pro',
    requiresKey: true,
    setupUrl: 'https://platform.kimi.com/console/api-keys',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    note: '智谱开放平台',
    region: 'mainland',
    protocol: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-5.3-flash',
    requiresKey: true,
    setupUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
  },
  {
    id: 'doubao',
    name: '豆包',
    note: '火山方舟',
    region: 'mainland',
    protocol: 'openai-compatible',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-seed-2-2-turbo-261215',
    requiresKey: true,
    setupUrl: 'https://console.volcengine.com/ark/region:cn-beijing/apiKey',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    note: '多家开源模型',
    region: 'mainland',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V4-Flash',
    requiresKey: true,
    setupUrl: 'https://cloud.siliconflow.cn/account/ak',
  },
  {
    id: 'claude',
    name: 'Claude',
    note: 'Anthropic',
    region: 'overseas',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-opus-5-6',
    requiresKey: true,
    setupUrl: 'https://platform.claude.com/settings/keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    note: 'GPT 系列',
    region: 'overseas',
    protocol: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.1-terra',
    requiresKey: true,
    setupUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    note: 'Google AI Studio',
    region: 'overseas',
    protocol: 'openai-compatible',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-helium',
    requiresKey: true,
    setupUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    note: '一个 Key 用多家模型',
    region: 'overseas',
    protocol: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: '',
    requiresKey: true,
    setupUrl: 'https://openrouter.ai/settings/keys',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    note: '邮件不离开本机',
    region: 'local',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: '',
    requiresKey: false,
    setupUrl: 'https://ollama.com/download',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    note: '邮件不离开本机',
    region: 'local',
    protocol: 'openai-compatible',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: '',
    requiresKey: false,
    setupUrl: 'https://lmstudio.ai/download',
  },
  {
    id: 'custom',
    name: '其他服务',
    note: 'OpenAI 兼容接口',
    region: 'custom',
    protocol: 'openai-compatible',
    baseUrl: '',
    defaultModel: '',
    requiresKey: false,
    setupUrl: null,
  },
];

const SERVICE_BY_ID = new Map(AI_SERVICE_CATALOG.map((service) => [service.id, service]));

export function getAiService(serviceId: AiServiceId): AiServiceDefinition {
  const service = SERVICE_BY_ID.get(serviceId);
  if (!service) {
    throw new Error(`未知的 AI 服务：${serviceId}`);
  }
  return service;
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLoopbackUrl(url: URL): boolean {
  return LOOPBACK_HOSTS.has(url.hostname) || url.hostname.endsWith('.localhost');
}

/**
 * 统一接口地址的写法：去掉结尾的斜杠与误粘贴的具体接口路径。
 * 返回 null 表示地址无效；公网地址必须使用 HTTPS，否则密钥与邮件内容会明文传输。
 */
export function normalizeAiBaseUrl(rawUrl: string): string | null {
  const url = URL.parse(rawUrl.trim());
  if (!url || url.username || url.password || url.search || url.hash) {
    return null;
  }
  const isEncrypted = url.protocol === 'https:';
  if (!isEncrypted && !(url.protocol === 'http:' && isLoopbackUrl(url))) {
    return null;
  }
  const pathname = url.pathname.replace(/\/(chat\/completions|models|v1\/messages)\/?$/, '').replace(/\/+$/, '');
  return `${url.origin}${pathname}`;
}

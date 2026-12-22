export const PROVIDER_IDS = [
  'gmail',
  'qq',
  'netease-163',
  'netease-126',
  'icloud',
  'outlook',
  'fastmail',
  'yahoo',
  'yandex',
  'tencent-exmail',
  'aliyun-qiye',
  'feishu',
  'zoho',
  'custom',
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ProviderCategory = 'personal' | 'business';

export type AuthMethod = 'password' | 'oauth2';

/** 走 HTTPS 的发信接口：graph 属于微软，gmail-api 属于 Google。供 SMTP 被停用或被网络拦截时使用 */
export type WebSendChannel = 'graph' | 'gmail-api';

/** none 只允许用于本机回环地址，由后端强制校验 */
export type ConnectionSecurity = 'tls' | 'starttls' | 'none';

export interface ServerEndpoint {
  host: string;
  port: number;
  security: ConnectionSecurity;
}

/** 同一服务商的一条线路，例如 Zoho 的国际版与中国版、网易的 VIP 邮箱 */
export interface ServerProfile {
  id: string;
  label: string;
  /** 命中这些邮箱域名时自动选中该线路 */
  domains: string[];
  /** 命中这些 MX 后缀时自动选中该线路 */
  mxSuffixes: string[];
  imap: ServerEndpoint;
  /** 按顺序尝试；部分网络会封禁其中的某个端口 */
  smtp: ServerEndpoint[];
  /** 该线路使用不同的后台地址时覆盖服务商默认值 */
  consoleUrl?: string;
}

export type UsernameFormat = 'full-address' | 'local-part';

/** 与标准协议的差异，仅供后端收发引擎使用 */
export interface ProviderTraits {
  /** 依次尝试的 IMAP 用户名格式 */
  imapUsernameFormats: UsernameFormat[];
  /** 登录后必须再次发送 ID 命令，否则 SELECT 会返回 Unsafe Login */
  requiresIdAfterLogin: boolean;
  /** 不支持 IDLE 时用哪条命令轮询新邮件 */
  pollCommand: 'NOOP' | 'SELECT';
  /** 通过 SMTP 发出的邮件是否由服务器自动存入“已发送” */
  savesSentCopy: boolean;
}

export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  category: ProviderCategory;
  /** 卡片副标题 */
  domainSummary: string;
  authMethod: AuthMethod;
  /** 卡片角标，例如“16位授权码” */
  credentialBadge: string;
  /** 表单字段名，例如“授权码” */
  credentialLabel: string;
  /** 常见长度，仅用于提示，不做强制校验 */
  credentialLength: number | null;
  consoleLabel: string;
  /** 服务商的官方后台，授权码在这里生成 */
  consoleUrl: string | null;
  /** 服务商自己写的图文教程 */
  guideUrl: string | null;
  /** 获取授权码的步骤 */
  credentialSteps: string[];
  /** 前置条件，例如需要管理员开启 */
  notice: string | null;
  serverProfiles: ServerProfile[];
  /** SMTP 不可用时可以改走的 HTTPS 发信接口；为空表示这家没有提供 */
  webSendChannel: WebSendChannel | null;
  traits: ProviderTraits;
}

import { Type, type Static } from 'typebox';
import type { AuthMethod, ProviderId, ServerEndpoint, WebSendChannel } from '../providers/provider-types.ts';
import { PROVIDER_IDS } from '../providers/provider-types.ts';
import type { FailureInfo } from './api-envelope.ts';
import { LIMITS } from '../limits.ts';

export const ServerEndpointSchema = Type.Object({
  host: Type.String({ minLength: 1, maxLength: 253, pattern: '^[A-Za-z0-9.\\-:\\[\\]]+$' }),
  port: Type.Integer({ minimum: 1, maximum: 65535 }),
  security: Type.Union([Type.Literal('tls'), Type.Literal('starttls'), Type.Literal('none')]),
});

const ServerPairSchema = Type.Object({ imap: ServerEndpointSchema, smtp: ServerEndpointSchema });
export type ServerPair = Static<typeof ServerPairSchema>;

const ProviderIdSchema = Type.Enum(PROVIDER_IDS);

const EmailSchema = Type.String({ minLength: 3, maxLength: LIMITS.emailLength, pattern: '^[^\\s@]+@[^\\s@]+$' });

export const DiscoverProviderBodySchema = Type.Object({ email: EmailSchema });
export type DiscoverProviderBody = Static<typeof DiscoverProviderBodySchema>;

export interface ProviderDiscoveryDto {
  providerId: ProviderId;
  serverProfileId: string | null;
  /** 仅自定义邮箱返回探测到的服务器 */
  servers: ServerPair | null;
  /** 识别依据，展示给用户以建立信任 */
  source: 'domain' | 'mx-record' | 'srv-record' | 'host-probe' | 'none';
}

const PasswordSchema = Type.String({ minLength: 1, maxLength: LIMITS.credentialLength });

const CredentialSchema = Type.Union([
  Type.Object({ kind: Type.Literal('password'), password: PasswordSchema }),
  Type.Object({
    kind: Type.Literal('oauth2'),
    /** 浏览器授权完成后得到的一次性凭证编号，令牌本身不经过前端 */
    grantId: Type.String({ minLength: 1, maxLength: 128 }),
  }),
]);

export const CreateAccountBodySchema = Type.Object({
  /** 由前端生成，用来接收接入进度事件 */
  setupId: Type.String({ minLength: 1, maxLength: 64 }),
  email: EmailSchema,
  displayName: Type.String({ maxLength: LIMITS.displayNameLength }),
  providerId: ProviderIdSchema,
  serverProfileId: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
  /** 用户在“服务器设置”里手动覆盖的地址 */
  servers: Type.Union([ServerPairSchema, Type.Null()]),
  /** 部分自建邮局的登录名与邮箱地址不同；为空时按服务商规则推断 */
  loginName: Type.Union([Type.String({ minLength: 1, maxLength: LIMITS.emailLength }), Type.Null()]),
  credential: CredentialSchema,
  useProxy: Type.Boolean(),
  /** SMTP 因网络原因不通时，允许先以“只收信”方式接入 */
  allowReceiveOnly: Type.Boolean(),
});
export type CreateAccountBody = Static<typeof CreateAccountBodySchema>;

export const UpdateAccountBodySchema = Type.Partial(
  Type.Object({
    displayName: Type.String({ maxLength: LIMITS.displayNameLength }),
    signatureHtml: Type.String({ maxLength: LIMITS.signatureLength }),
    useProxy: Type.Boolean(),
    sortOrder: Type.Integer({ minimum: 0, maximum: 1000 }),
    servers: ServerPairSchema,
  }),
);
export type UpdateAccountBody = Static<typeof UpdateAccountBodySchema>;

/** 登录授权的账户重新授权走 /api/oauth/microsoft/start，不经过这里 */
export const UpdateCredentialBodySchema = Type.Object({ password: PasswordSchema });
export type UpdateCredentialBody = Static<typeof UpdateCredentialBodySchema>;

export type AccountStatus = 'connecting' | 'syncing' | 'online' | 'offline' | 'auth-required';

export type OutgoingChannel = 'smtp' | WebSendChannel;

export const SelectOutgoingChannelBodySchema = Type.Object({
  channel: Type.Union([Type.Literal('smtp'), Type.Literal('graph'), Type.Literal('gmail-api')]),
});
export type SelectOutgoingChannelBody = Static<typeof SelectOutgoingChannelBodySchema>;

/** HTTPS 发信通道的授权情况，只在用户打开发信设置时读取 */
export interface WebSendAuthorizationDto {
  isAuthorized: boolean;
  /** 上次填写的 Google 应用；沿用它重新授权时不必再填 */
  googleClientId: string | null;
}

export interface AccountDto {
  id: string;
  email: string;
  displayName: string;
  providerId: ProviderId;
  authMethod: AuthMethod;
  imap: ServerEndpoint;
  smtp: ServerEndpoint;
  useProxy: boolean;
  outgoingChannel: OutgoingChannel;
  signatureHtml: string;
  sortOrder: number;
  status: AccountStatus;
  failure: FailureInfo | null;
  lastSyncedAt: number | null;
}

export type SetupStep = 'imap' | 'smtp' | 'folders';
export type SetupStepState = 'running' | 'done' | 'failed' | 'skipped';

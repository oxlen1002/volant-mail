import { Type, type Static } from 'typebox';
import { LIMITS } from '../limits.ts';
import { GOOGLE_CLIENT_ID_PATTERN } from '../providers/google-application.ts';

/**
 * mail：Outlook 收发信；graph-send：SMTP 被微软停用时改走 Graph 发信；
 * gmail-send：SMTP 被网络拦截时改走 Gmail 接口发信。
 */
export type OAuthPurpose = 'mail' | 'graph-send' | 'gmail-send';

export const StartMicrosoftOAuthBodySchema = Type.Object({
  purpose: Type.Union([Type.Literal('mail'), Type.Literal('graph-send')]),
  emailHint: Type.String({ maxLength: LIMITS.emailLength }),
  /** 为已有账户重新授权时传入 */
  accountId: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
});
export type StartMicrosoftOAuthBody = Static<typeof StartMicrosoftOAuthBodySchema>;

/** 用户在 Google 登记的应用。个人用途的应用只有登记它的账户能授权，因此按邮箱账户分别保存 */
export const GoogleApplicationSchema = Type.Object({
  clientId: Type.String({ maxLength: 200, pattern: GOOGLE_CLIENT_ID_PATTERN.source }),
  /** Google 把它称作密钥，但桌面应用的密钥并不能证明身份，只是换取令牌时的必填项 */
  clientSecret: Type.String({ minLength: 1, maxLength: 200, pattern: '^[\\x21-\\x7e]+$' }),
});
export type GoogleApplication = Static<typeof GoogleApplicationSchema>;

export const StartGoogleOAuthBodySchema = Type.Object({
  accountId: Type.String({ minLength: 1, maxLength: 64 }),
  /** 为空表示沿用上次授权时填写的应用 */
  application: Type.Union([GoogleApplicationSchema, Type.Null()]),
});
export type StartGoogleOAuthBody = Static<typeof StartGoogleOAuthBodySchema>;

export interface OAuthStartDto {
  flowId: string;
  authorizationUrl: string;
}

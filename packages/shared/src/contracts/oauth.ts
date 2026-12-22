import { Type, type Static } from 'typebox';
import { LIMITS } from '../limits.ts';

/** mail：收发信；graph-send：SMTP 被微软停用时改走 Graph 发信 */
export const StartOAuthBodySchema = Type.Object({
  purpose: Type.Union([Type.Literal('mail'), Type.Literal('graph-send')]),
  emailHint: Type.String({ maxLength: LIMITS.emailLength }),
  /** 为已有账户重新授权时传入 */
  accountId: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
});
export type StartOAuthBody = Static<typeof StartOAuthBodySchema>;
export type OAuthPurpose = StartOAuthBody['purpose'];

export interface OAuthStartDto {
  flowId: string;
  authorizationUrl: string;
}

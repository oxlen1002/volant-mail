import type { AccountDto, FailureInfo } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';

/** 账户设置里的两项：登录凭据、发信方式 */
export type AccountTopic = 'credential' | 'outgoing';

/** 寄送失败后应该去账户设置的哪一项处理；返回 null 表示去那里也没有用，例如收件人写错了 */
export function findAccountRemedy(failure: FailureInfo | null, account: Pick<AccountDto, 'providerId' | 'outgoingChannel'> | undefined): AccountTopic | null {
  if (!failure || !account) {
    return null;
  }
  switch (failure.code) {
    case 'MAIL_SMTP_BLOCKED':
    case 'MAIL_SMTP_AUTH_DISABLED':
      return getProvider(account.providerId).webSendChannel ? 'outgoing' : null;
    case 'MAIL_API_DISABLED':
      return 'outgoing';
    case 'OAUTH_GRANT_EXPIRED':
    case 'OAUTH_CLIENT_MISSING':
      return account.outgoingChannel === 'smtp' ? 'credential' : 'outgoing';
    case 'MAIL_AUTH_FAILED':
    case 'MAIL_SERVICE_DISABLED':
      return 'credential';
    default:
      return null;
  }
}

/** 同一封信的寄送提示共用一个名字，后来的替换先前的 */
export const getDeliveryToastKey = (draftId: string): string => `delivery-${draftId}`;

/** 仍会自动重试的邮件此刻在等什么 */
export function describeDeliveryDelay({ code }: FailureInfo): string {
  switch (code) {
    case 'MAIL_SMTP_BLOCKED':
      return '发信端口被当前网络拦截，正在自动重试';
    case 'MAIL_RATE_LIMITED':
      return '服务器限制了发送频率，稍后自动重试';
    default:
      return '等待网络恢复后自动寄出';
  }
}

import type { ErrorCode } from '@volant/shared/errors';
import { AppError } from '../../utils/app-error.ts';
import { postMail, type WebDeliveryReply } from './web-delivery.ts';

/** 新旧两种错误格式并存：errors 是 Gmail 自己的，details 来自 Google 的统一网关 */
interface GmailErrorBody {
  error?: {
    message?: string;
    errors?: Array<{ reason?: string }>;
    details?: Array<{ reason?: string }>;
  };
}

interface GmailAccess {
  sendUrl: string;
  accessToken: string;
  proxyUrl: string | null;
}

const MIME_CONTENT_TYPE = 'message/rfc822';
/** 没有收件人的邮件不会寄给任何人，Google 会以 400 拒绝；能走到这一步，说明权限与接口都已就绪 */
const PROBE_MESSAGE = Buffer.from('Subject: \r\n\r\n');
const BAD_REQUEST_STATUS = 400;

const CODE_BY_REASON: Readonly<Record<string, ErrorCode>> = {
  accessNotConfigured: 'MAIL_API_DISABLED',
  SERVICE_DISABLED: 'MAIL_API_DISABLED',
  insufficientPermissions: 'OAUTH_GRANT_EXPIRED',
  ACCESS_TOKEN_SCOPE_INSUFFICIENT: 'OAUTH_GRANT_EXPIRED',
  dailyLimitExceeded: 'MAIL_RATE_LIMITED',
  rateLimitExceeded: 'MAIL_RATE_LIMITED',
  userRateLimitExceeded: 'MAIL_RATE_LIMITED',
};

const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  401: 'OAUTH_GRANT_EXPIRED',
  429: 'MAIL_RATE_LIMITED',
};

function describeRejection({ status, body }: WebDeliveryReply, serverErrorCode: ErrorCode): AppError {
  const { error } = body as GmailErrorBody;
  const reasons = [...(error?.errors ?? []), ...(error?.details ?? [])].flatMap(({ reason }) => reason ?? []);
  const knownReason = reasons.find((reason) => Object.hasOwn(CODE_BY_REASON, reason));
  const fallbackCode = status >= 500 ? serverErrorCode : 'MAIL_MESSAGE_REJECTED';
  const code = (knownReason ? CODE_BY_REASON[knownReason] : CODE_BY_STATUS[status]) ?? fallbackCode;
  return new AppError(code, { detail: [status, reasons[0], error?.message].filter(Boolean).join(' · ') });
}

/** 通过 Gmail 接口投递 MIME，收件人与密送名单取自邮件头；成功后由服务器自动存入“已发送” */
export async function sendViaGmail({ mime, ...access }: GmailAccess & { mime: Buffer }): Promise<void> {
  const reply = await postMail({ ...access, contentType: MIME_CONTENT_TYPE, body: mime });
  if (!reply.isAccepted) {
    // Google 内部出错时邮件可能已经收下，按“结果未知”处理，不自动重发
    throw describeRejection(reply, 'DELIVERY_UNCERTAIN');
  }
}

/** 授权之后立即确认接口真的能用，不必等到用户寄出第一封信才发现没有启用 Gmail API */
export async function verifyGmailAccess(access: GmailAccess): Promise<void> {
  const reply = await postMail({ ...access, contentType: MIME_CONTENT_TYPE, body: PROBE_MESSAGE });
  if (!reply.isAccepted && reply.status !== BAD_REQUEST_STATUS) {
    throw describeRejection(reply, 'MAIL_SERVER_ERROR');
  }
}

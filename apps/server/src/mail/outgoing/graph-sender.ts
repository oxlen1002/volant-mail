import { MAIL_POLICY } from '../../config/mail-policy.ts';
import { AppError } from '../../utils/app-error.ts';

interface GraphErrorBody {
  error?: { code?: string; message?: string };
}

/** 出现这些错误时连接尚未建立，请求必然没有发出，可以放心自动重试 */
const UNSENT_ERROR_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function isUnsentError(error: unknown): boolean {
  const cause = error instanceof Error ? (error.cause as NodeJS.ErrnoException | undefined) : undefined;
  return UNSENT_ERROR_CODES.has(cause?.code ?? '');
}

/** 微软关闭 SMTP 发信的账户改用 Graph 投递同一份 MIME；成功后由服务器自动存入“已发送” */
export async function sendViaGraph(sendMailUrl: string, accessToken: string, raw: Buffer): Promise<void> {
  let response: Response;
  try {
    response = await fetch(sendMailUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'text/plain' },
      body: raw.toString('base64'),
      signal: AbortSignal.timeout(MAIL_POLICY.delivery.smtpSocketTimeoutMs),
    });
  } catch (error) {
    // 连接建立之后才出错时，请求可能已经到达微软，只是响应丢失
    throw new AppError(isUnsentError(error) ? 'MAIL_NETWORK_UNREACHABLE' : 'DELIVERY_UNCERTAIN', {
      detail: String(error),
      cause: error,
    });
  }
  if (response.ok) {
    return;
  }
  const body = (await response.json().catch(() => ({}))) as GraphErrorBody;
  const detail = [response.status, body.error?.code, body.error?.message].filter(Boolean).join(' · ');
  if (response.status === 401) {
    throw new AppError('OAUTH_GRANT_EXPIRED', { detail });
  }
  if (response.status === 429) {
    throw new AppError('MAIL_RATE_LIMITED', { detail });
  }
  throw new AppError('MAIL_MESSAGE_REJECTED', { detail });
}

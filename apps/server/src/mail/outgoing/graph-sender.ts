import { AppError } from '../../utils/app-error.ts';
import { postMail } from './web-delivery.ts';

interface GraphErrorBody {
  error?: { code?: string; message?: string };
}

interface GraphDelivery {
  sendUrl: string;
  accessToken: string;
  mime: Buffer;
  proxyUrl: string | null;
}

/** 通过 Microsoft Graph 投递同一份 MIME；成功后由服务器自动存入“已发送” */
export async function sendViaGraph({ sendUrl, accessToken, mime, proxyUrl }: GraphDelivery): Promise<void> {
  const reply = await postMail({
    sendUrl,
    accessToken,
    // Graph 要求把 MIME 再做一次 base64
    contentType: 'text/plain',
    body: Buffer.from(mime.toString('base64')),
    proxyUrl,
  });
  if (reply.isAccepted) {
    return;
  }
  const { error } = reply.body as GraphErrorBody;
  const detail = [reply.status, error?.code, error?.message].filter(Boolean).join(' · ');
  if (reply.status === 401) {
    throw new AppError('OAUTH_GRANT_EXPIRED', { detail });
  }
  if (reply.status === 429) {
    throw new AppError('MAIL_RATE_LIMITED', { detail });
  }
  throw new AppError('MAIL_MESSAGE_REJECTED', { detail });
}

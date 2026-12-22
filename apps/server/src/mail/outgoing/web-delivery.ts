import type { Socket } from 'node:net';
import { text as readText } from 'node:stream/consumers';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import { openConnection, sendRequest, toConnectionTarget } from '../../network/service-connection.ts';
import { AppError } from '../../utils/app-error.ts';
import { mapMailError } from '../mail-error-mapper.ts';

/** 通过服务商的 HTTPS 接口投递一封邮件 */
export interface WebDelivery {
  sendUrl: string;
  accessToken: string;
  contentType: string;
  body: Buffer;
  /** 为空表示直连 */
  proxyUrl: string | null;
}

export interface WebDeliveryReply {
  isAccepted: boolean;
  status: number;
  /** 接口返回的 JSON；不是 JSON 时为空对象 */
  body: unknown;
}

function parseReply(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return {};
  }
}

/**
 * 发出请求并取回答复。连接先单独建立：在那之前出错说明邮件必然没有寄出，可以放心自动重试；
 * 之后才出错时，请求可能已经到达，只是答复丢失，绝不能自动重发。
 */
export async function postMail({ sendUrl, accessToken, contentType, body, proxyUrl }: WebDelivery): Promise<WebDeliveryReply> {
  const { webConnectTimeoutMs, webReplyTimeoutMs } = MAIL_POLICY.delivery;
  const url = new URL(sendUrl);
  let connection: Socket;
  try {
    connection = await openConnection(toConnectionTarget(url), { proxyUrl, timeoutMs: webConnectTimeoutMs });
  } catch (error) {
    throw mapMailError(error);
  }
  try {
    const response = await sendRequest(connection, url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': contentType },
      body,
      signal: AbortSignal.timeout(webReplyTimeoutMs),
    });
    const status = response.statusCode ?? 0;
    return { isAccepted: status >= 200 && status < 300, status, body: parseReply(await readText(response)) };
  } catch (error) {
    throw new AppError('DELIVERY_UNCERTAIN', { detail: String(error), cause: error });
  }
}

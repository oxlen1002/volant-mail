import SMTPConnection, { type SMTPConnectionAuth, type SMTPConnectionSendInfo } from 'nodemailer/lib/smtp-connection';
import XOAuth2 from 'nodemailer/lib/xoauth2';
import { MAIL_POLICY } from '../../config/mail-policy.ts';
import { openProxySocket } from '../../network/proxy-socket.ts';
import { AppError } from '../../utils/app-error.ts';
import type { MailConnectionOptions } from '../mail-connection.ts';
import { isConnectivityFailure, mapMailError } from '../mail-error-mapper.ts';

/** 不在 EHLO 中暴露本机主机名，否则会被写进收件人看到的邮件头 */
const CLIENT_NAME = '[127.0.0.1]';

export interface DeliveryEnvelope {
  from: string;
  to: string[];
}

export interface DeliveryReceipt {
  /** 部分收件人被拒收时，其余人仍会收到 */
  rejectedRecipients: string[];
}

type StepCallback<TResult> = (error?: Error | null, result?: TResult) => void;

function toConnectionAuth({ username, authentication }: MailConnectionOptions): SMTPConnectionAuth {
  if (authentication.kind === 'password') {
    return { user: username, pass: authentication.password };
  }
  return {
    type: 'OAuth2',
    user: username,
    oauth2: new XOAuth2({ user: username, accessToken: authentication.accessToken, expires: authentication.expiresAt }),
  };
}

/**
 * 一次 SMTP 投递会话。
 * 连接与登录发生在 open 中，此时失败可以放心换端口重试；
 * send 中途断开则无法确定服务器是否已经收下，绝不能自动重发。
 */
export class SmtpSession {
  readonly #connection: SMTPConnection;

  private constructor(connection: SMTPConnection) {
    this.#connection = connection;
  }

  static async open(options: MailConnectionOptions): Promise<SmtpSession> {
    const { endpoint, proxyUrl } = options;
    const { smtpConnectTimeoutMs, smtpSocketTimeoutMs } = MAIL_POLICY.delivery;
    try {
      const proxySocket = proxyUrl ? await openProxySocket(proxyUrl, endpoint, smtpConnectTimeoutMs) : null;
      const connection = new SMTPConnection({
        host: endpoint.host,
        port: endpoint.port,
        secure: endpoint.security === 'tls',
        requireTLS: endpoint.security === 'starttls',
        ignoreTLS: endpoint.security === 'none',
        name: CLIENT_NAME,
        connectionTimeout: smtpConnectTimeoutMs,
        greetingTimeout: smtpConnectTimeoutMs,
        socketTimeout: smtpSocketTimeoutMs,
        logger: false,
        ...(proxySocket ? { connection: proxySocket } : {}),
      });
      // 每一步的失败都由 #runStep 处理，这里仅防止收尾阶段的错误变成未捕获异常
      connection.on('error', () => undefined);
      const session = new SmtpSession(connection);
      try {
        await session.#runStep<void>((callback) => connection.connect(callback));
        await session.#runStep<boolean>((callback) => connection.login(toConnectionAuth(options), callback));
        return session;
      } catch (error) {
        connection.close();
        throw error;
      }
    } catch (error) {
      throw mapMailError(error);
    }
  }

  async send(envelope: DeliveryEnvelope, raw: Buffer): Promise<DeliveryReceipt> {
    try {
      const info = await this.#runStep<SMTPConnectionSendInfo>((callback) =>
        this.#connection.send({ from: envelope.from, to: envelope.to, size: raw.length }, raw, callback),
      );
      return { rejectedRecipients: info?.rejected ?? [] };
    } catch (error) {
      const failure = mapMailError(error);
      throw isConnectivityFailure(failure)
        ? new AppError('DELIVERY_UNCERTAIN', { detail: failure.detail, cause: error })
        : failure;
    }
  }

  close(): void {
    this.#connection.quit();
    this.#connection.close();
  }

  /** 把回调与 error/end 事件统一成一个 Promise，任何一种结束方式都不会让调用方永久等待 */
  #runStep<TResult>(run: (callback: StepCallback<TResult>) => void): Promise<TResult | undefined> {
    return new Promise((resolve, reject) => {
      const settle = (complete: () => void): void => {
        this.#connection.off('error', handleError);
        this.#connection.off('end', handleEnd);
        complete();
      };
      const handleError = (error: Error): void => settle(() => reject(error));
      const handleEnd = (): void =>
        settle(() => reject(Object.assign(new Error('服务器关闭了连接'), { code: 'ECONNECTION' })));
      this.#connection.once('error', handleError);
      this.#connection.once('end', handleEnd);
      run((error, result) => settle(() => (error ? reject(error) : resolve(result))));
    });
  }
}

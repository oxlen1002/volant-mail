import type { AddressInfo } from 'node:net';
import imapkit, { type Control, type IMAPServer, type IMAPServerOptions, type ScriptRule } from 'imapkit';
import { SMTPServer, type SMTPServerAuthentication, type SMTPServerSession } from 'smtp-server';
import { FOLDER_LAYOUTS, type FolderLayoutName } from './folder-layout.ts';

export interface SandboxUser {
  email: string;
  password: string;
  displayName: string;
  /** 登录名与邮箱地址不同的服务商，例如 iCloud 使用 @ 之前的部分 */
  loginName?: string;
  layout?: FolderLayoutName;
  /** 模拟 Gmail、Outlook：经 SMTP 发出的邮件由服务器自动存入“已发送” */
  savesSentCopy?: boolean;
}

export interface MailSandboxOptions {
  users: SandboxUser[];
  plugins?: string[];
  quirks?: string[];
  /** 端口缺省为 0，由系统分配 */
  imapPort?: number;
  smtpPort?: number;
  oauthPort?: number;
  /** 模拟网易：登录后未发送 ID 就 SELECT 会被判定为不安全登录 */
  requiresIdAfterLogin?: boolean;
  /** 模拟网易：打开文件夹与查询状态时都不报告 UIDNEXT */
  omitsUidNext?: boolean;
  /** 在模拟的 Microsoft 登录服务里注册这个应用，授权请求会自动通过 */
  microsoftClientId?: string;
  /** 模拟 Google 登录与 Gmail 接口，并注册这个应用；授权请求会自动通过 */
  googleApplication?: { clientId: string; clientSecret: string };
  /** 访问令牌有效期（秒）；设得很短可以检验自动续期 */
  accessTokenTtl?: number;
}

export type SmtpStage = 'connect' | 'auth' | 'mail' | 'recipient' | 'data';

/** 让 SMTP 在指定阶段失败，用于验证错误提示与重试策略 */
export interface SmtpFault {
  stage: SmtpStage;
  code: number;
  message: string;
  /** 直接断开连接而不是返回错误码 */
  shouldDisconnect?: boolean;
}

const DEFAULT_PLUGINS = ['ID', 'IDLE', 'MOVE', 'UIDPLUS', 'SPECIAL-USE', 'LITERALPLUS', 'UNSELECT', 'NAMESPACE'];
const OAUTH_PLUGINS = ['SASL-IR', 'XOAUTH2'];
const LOOPBACK_HOST = '127.0.0.1';
/** 与 Entra ID 一致：没有这个作用域的令牌不能登录邮箱 */
const OUTLOOK_MAIL_SCOPE = 'https://outlook.office.com/IMAP.AccessAsUser.All';
/** 与真实服务器一样，投递到不存在的本地用户会在 RCPT 阶段被拒收 */
const UNKNOWN_RECIPIENT_PREFIX = 'unknown@';
/** 本机回调地址按规范忽略端口，因此这里不写端口；主机名必须与登记的一致 */
const MICROSOFT_REDIRECT_URI = 'http://localhost/oauth/callback';
const GOOGLE_REDIRECT_URI = 'http://127.0.0.1/oauth/callback';

class SmtpReplyError extends Error {
  readonly responseCode: number;

  constructor(responseCode: number, message: string) {
    super(message);
    this.responseCode = responseCode;
  }
}

/** 网易在 SELECT 时检查本次会话是否发送过 ID；登录前发送的不算 */
function createUnsafeLoginRules(): ScriptRule[] {
  const identifiedSessions = new Set<number>();
  return [
    {
      on: 'command',
      command: 'ID',
      when: (context) => {
        if (context.state !== 'Not Authenticated') {
          identifiedSessions.add(context.session);
        }
        return false;
      },
      drop: true,
    },
    {
      on: 'command',
      command: ['SELECT', 'EXAMINE'],
      when: (context) => !identifiedSessions.has(context.session),
      send: '$TAG NO SELECT Unsafe Login. Please contact kefu@188.com for help\r\n',
    },
  ];
}

/**
 * 网易不报告 UIDNEXT：打开文件夹时没有这一行，查询状态时命令照常成功，只是结果里少了这一项。
 * 这是服务器的固定特征而不是故障，写成插件，测试清空脚本规则时不会一并去掉。
 */
function omitUidNext(server: IMAPServer): void {
  server.outputHandlers.push((_connection, response, description) => {
    if (description === 'SELECT UIDNEXT' || description === 'EXAMINE UIDNEXT') {
      response.skipResponse = true;
    } else if (response.command === 'STATUS') {
      // 状态列表形如（名称 值 名称 值 …），名称与值要一起去掉
      const statusItems: Array<{ value: string } | number> = response.attributes[1];
      const nameIndex = statusItems.findIndex((item) => typeof item === 'object' && item.value === 'UIDNEXT');
      if (nameIndex >= 0) {
        statusItems.splice(nameIndex, 2);
      }
    }
  });
}

/** 模拟的登录服务。Google 与微软换发刷新令牌的规则不同，注册了 Google 应用时按 Google 的来 */
function createOAuthOptions({ oauthPort, accessTokenTtl, microsoftClientId, googleApplication }: MailSandboxOptions): IMAPServerOptions['oauth'] {
  const clients = {
    ...(microsoftClientId ? { [microsoftClientId]: { redirectUris: [MICROSOFT_REDIRECT_URI], consent: 'approve' as const } } : {}),
    ...(googleApplication
      ? { [googleApplication.clientId]: { secret: googleApplication.clientSecret, redirectUris: [GOOGLE_REDIRECT_URI], consent: 'approve' as const } }
      : {}),
  };
  return {
    port: oauthPort ?? 0,
    host: LOOPBACK_HOST,
    microsoft: true,
    mailScope: OUTLOOK_MAIL_SCOPE,
    ...(googleApplication
      ? // 只在首次授权时给出刷新令牌，续期不再更换
        { google: true, refreshTokens: 'always' as const }
      : // 每次续期都会换发新的刷新令牌，重复使用旧令牌会让整个授权失效
        { rotateRefreshTokens: true }),
    ...(accessTokenTtl ? { accessTokenTtl } : {}),
    ...(Object.keys(clients).length > 0 ? { clients } : {}),
  };
}

async function readStream(stream: AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const streamChunk of stream) {
    chunks.push(streamChunk);
  }
  return Buffer.concat(chunks);
}

/**
 * 跑在本机回环地址上的一整套邮件服务：IMAP、SMTP、微软与 Google 的登录和发信接口。
 * 自动化测试和离线体验共用它，任何数据都不会离开这台电脑。
 */
export class MailSandbox {
  readonly imapServer: IMAPServer;
  readonly #smtpServer: SMTPServer;
  readonly #users: SandboxUser[];
  imapPort = 0;
  smtpPort = 0;
  oauthPort = 0;
  smtpFault: SmtpFault | null = null;
  /** SMTP 收到的每一封信，测试据此确认没有重复投递 */
  readonly acceptedMessages: Array<{ sender: string; recipients: string[]; raw: Buffer }> = [];

  constructor(options: MailSandboxOptions) {
    this.#users = options.users;
    this.imapServer = imapkit({
      plugins: [...(options.plugins ?? DEFAULT_PLUGINS), ...OAUTH_PLUGINS, ...(options.omitsUidNext ? [omitUidNext] : [])],
      ...(options.quirks ? { quirks: options.quirks } : {}),
      ...(options.requiresIdAfterLogin ? { script: createUnsafeLoginRules() } : {}),
      users: Object.fromEntries(
        options.users.map((user) => [
          user.loginName ?? user.email,
          { password: user.password, displayName: user.displayName, storage: FOLDER_LAYOUTS[user.layout ?? 'standard'] },
        ]),
      ),
      oauth: createOAuthOptions(options),
    });
    this.#smtpServer = this.#createSmtpServer();
  }

  async start(ports: { imapPort?: number; smtpPort?: number } = {}): Promise<this> {
    this.imapPort = await this.imapServer.start(ports.imapPort ?? 0, LOOPBACK_HOST);
    this.oauthPort = Number(new URL(this.imapServer.oauth?.issuer ?? '').port);
    await new Promise<void>((resolve, reject) => {
      this.#smtpServer.once('error', reject);
      this.#smtpServer.listen(ports.smtpPort ?? 0, LOOPBACK_HOST, resolve);
    });
    this.smtpPort = (this.#smtpServer.server.address() as AddressInfo).port;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.#smtpServer.close(() => resolve()));
    await this.imapServer.stop();
  }

  /** 以运维视角读写某个账户的信箱，变化会像真实投递一样推送给已连接的客户端 */
  mailbox(email: string): Control {
    const user = this.#findUser(email);
    if (!user) {
      throw new Error(`沙盒中没有这个用户：${email}`);
    }
    return this.imapServer.control.account(user.loginName ?? user.email);
  }

  /** 模拟服务器不可达：断开全部会话并停止接受新连接，信箱内容保留 */
  async suspendImap(): Promise<void> {
    await this.imapServer.stop();
  }

  async resumeImap(): Promise<void> {
    await this.imapServer.start(this.imapPort, LOOPBACK_HOST);
  }

  /** 模拟连接被中间设备切断：服务器仍可用，客户端应当自动重连 */
  dropImapSessions(): void {
    for (const { session } of this.imapServer.control.sessions()) {
      this.imapServer.control.disconnect(session);
    }
  }

  #findUser(email: string): SandboxUser | undefined {
    const normalizedEmail = email.toLowerCase();
    return this.#users.find((user) => user.email.toLowerCase() === normalizedEmail);
  }

  #createSmtpServer(): SMTPServer {
    const respond = (stage: SmtpStage, session: SMTPServerSession, callback: (error?: Error | null) => void): boolean => {
      const fault = this.smtpFault;
      if (fault?.stage !== stage) {
        return false;
      }
      if (fault.shouldDisconnect) {
        this.#disconnect(session);
      } else {
        callback(new SmtpReplyError(fault.code, fault.message));
      }
      return true;
    };
    return new SMTPServer({
      disabledCommands: ['STARTTLS'],
      allowInsecureAuth: true,
      authMethods: ['PLAIN', 'LOGIN', 'XOAUTH2'],
      logger: false,
      onConnect: (session, callback) => {
        if (!respond('connect', session, callback)) callback();
      },
      onAuth: (authentication, session, callback) => {
        if (respond('auth', session, callback)) return;
        const user = this.#authenticate(authentication);
        if (user) {
          callback(null, { user: user.email });
        } else {
          callback(new SmtpReplyError(535, '5.7.8 Error: authentication failed'));
        }
      },
      onMailFrom: (_address, session, callback) => {
        if (!respond('mail', session, callback)) callback();
      },
      onRcptTo: ({ address }, session, callback) => {
        if (respond('recipient', session, callback)) return;
        callback(address.startsWith(UNKNOWN_RECIPIENT_PREFIX) ? new SmtpReplyError(550, '5.1.1 User unknown') : null);
      },
      onData: (stream, session, callback) => {
        void readStream(stream).then((raw) => {
          if (respond('data', session, callback)) return;
          this.#deliver(session, raw);
          callback(null, 'OK: message queued');
        }, callback);
      },
    });
  }

  #disconnect(session: SMTPServerSession): void {
    for (const connection of this.#smtpServer.connections) {
      if (connection.session?.id === session.id) {
        connection.close();
      }
    }
  }

  #authenticate(authentication: SMTPServerAuthentication): SandboxUser | null {
    const user = this.#users.find((candidate) =>
      [candidate.email, candidate.loginName].includes(authentication.username),
    );
    if (!user) {
      return null;
    }
    if (authentication.method === 'XOAUTH2') {
      const check = this.imapServer.checkAccessToken(authentication.accessToken ?? '', user.email, 'smtp');
      return 'user' in check && check.user ? user : null;
    }
    return authentication.password === user.password ? user : null;
  }

  #deliver(session: SMTPServerSession, raw: Buffer): void {
    const sender = String(session.user);
    const recipients = session.envelope.rcptTo.map((recipient) => recipient.address);
    this.acceptedMessages.push({ sender, recipients, raw });
    for (const recipient of recipients) {
      if (this.#findUser(recipient)) {
        this.mailbox(recipient).addMessage('INBOX', { raw });
      }
    }
    if (this.#findUser(sender)?.savesSentCopy) {
      const sentFolder = this.mailbox(sender).listMailboxes().find((mailbox) => mailbox.specialUse?.includes('\\Sent'));
      if (sentFolder) {
        this.mailbox(sender).addMessage(sentFolder.path, { raw, flags: ['\\Seen'] });
      }
    }
  }
}

export async function startMailSandbox(options: MailSandboxOptions): Promise<MailSandbox> {
  const sandbox = new MailSandbox(options);
  return sandbox.start({
    ...(options.imapPort ? { imapPort: options.imapPort } : {}),
    ...(options.smtpPort ? { smtpPort: options.smtpPort } : {}),
  });
}

import type { ErrorCode } from '@volant/shared/errors';
import { AppError } from '../utils/app-error.ts';

/** IMAP、SMTP 与系统网络层错误的公共字段；各库的错误类型不同，只取这里用到的部分 */
interface MailProtocolError {
  code?: unknown;
  message?: unknown;
  authenticationFailed?: unknown;
  tlsFailed?: unknown;
  responseText?: unknown;
  response?: unknown;
  responseCode?: unknown;
  serverResponseCode?: unknown;
  reason?: unknown;
  cause?: unknown;
}

const TIMEOUT_CODES = new Set([
  'CONNECT_TIMEOUT',
  'GREETING_TIMEOUT',
  'UPGRADE_TIMEOUT',
  'ETIMEOUT',
  'ETIMEDOUT',
  'LockTimeout',
  'ERR_SOCKET_CONNECTION_TIMEOUT',
]);

const NETWORK_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'EAI_FAIL',
  'EDNS',
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ECONNECTION',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'EPIPE',
  'ESOCKET',
  'NoConnection',
  'EConnectionClosed',
  'StateLogout',
  'ClosedAfterConnectText',
  'ClosedAfterConnectTLS',
  'ProxyError',
  'EPROXY',
]);

/** 分块下载时有一段始终取不到：服务器漏答，或邮件在下载期间被移走 */
const INCOMPLETE_DOWNLOAD_CODE = 'DownloadIncomplete';

const TLS_CODE_PATTERN = /^(CERT_|ERR_TLS|ERR_SSL|EPROTO$|ETLS$|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH|STARTTLS_INJECTION)/;

/** node:sqlite 自己的错误；参数类型不对时抛出的是 TypeError，由下面的类型判断覆盖 */
const DATABASE_CODE_PATTERN = /^ERR_(SQLITE|INVALID_STATE)/;

const RUNTIME_FAULT_TYPES = [TypeError, RangeError, ReferenceError, SyntaxError] as const;

interface ResponseRule {
  pattern: RegExp;
  code: ErrorCode;
  message?: string;
}

/** 各服务商拒绝登录时的说明文字，顺序即优先级 */
const AUTH_RESPONSE_RULES: readonly ResponseRule[] = [
  { pattern: /5\.7\.139|SmtpClientAuth\w* is disabled/i, code: 'MAIL_SMTP_AUTH_DISABLED' },
  {
    // QQ 邮箱把多种原因合并成一句话返回，此时必须同时提示两种可能
    pattern: /service is not open.*password|account is abnormal/i,
    code: 'MAIL_AUTH_FAILED',
    message: '登录被拒绝。请确认已在邮箱后台开启 IMAP/SMTP 服务，并且填写的是授权码而不是登录密码',
  },
  {
    pattern:
      /not enabled for imap|enable imap|imap (access |service )?(is )?(disabled|not enabled)|yet to enable imap|authenticated but not connected|service is not open|has no permission to login/i,
    code: 'MAIL_SERVICE_DISABLED',
  },
  {
    pattern: /application-specific password|app(lication)? password (is )?required|authorized code|web login required/i,
    code: 'MAIL_AUTH_FAILED',
    message: '这个邮箱不接受登录密码，请到后台生成专用的授权码或应用密码',
  },
  {
    pattern: /unsafe login/i,
    code: 'MAIL_AUTH_FAILED',
    message: '网易判定本次登录不安全。请先在网页版邮箱登录一次，再重新验证',
  },
  { pattern: /too many|rate limit|temporar|try again later|throttl|system busy/i, code: 'MAIL_RATE_LIMITED' },
];

const RATE_LIMIT_PATTERN = /too many|rate limit|frequen|throttl|try again later|simultaneous|over quota|exceeded .*limit/i;

function toText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function extractServerReply(error: MailProtocolError): string {
  return [error.responseText, error.response, error.reason].map(toText).find((text) => text !== '') ?? '';
}

/** 服务器回复可能附带邮箱地址之外的敏感串，只保留首段可读文字 */
function toDetail(error: MailProtocolError): string | null {
  const reply = extractServerReply(error) || toText(error.message);
  return reply ? reply.replace(/\s+/g, ' ').slice(0, 500) : null;
}

function isTlsFailure(error: MailProtocolError): boolean {
  const code = toText(error.code);
  return (
    error.tlsFailed === true ||
    TLS_CODE_PATTERN.test(code) ||
    // Nodemailer 会把证书错误统一包装为 ESOCKET，只能从文案区分
    (code === 'ESOCKET' && /certificate|self.signed|ssl routines|wrong version number/i.test(toText(error.message)))
  );
}

function mapAuthenticationFailure(reply: string): { code: ErrorCode; message?: string } {
  const rule = AUTH_RESPONSE_RULES.find(({ pattern }) => pattern.test(reply));
  if (!rule) {
    return { code: 'MAIL_AUTH_FAILED' };
  }
  return rule.message ? { code: rule.code, message: rule.message } : { code: rule.code };
}

function mapSmtpRejection(error: MailProtocolError): ErrorCode | null {
  const responseCode = typeof error.responseCode === 'number' ? error.responseCode : 0;
  const code = toText(error.code);
  if (code === 'EENVELOPE') {
    return responseCode >= 400 && responseCode < 500 ? 'MAIL_RATE_LIMITED' : 'MAIL_RECIPIENT_REJECTED';
  }
  if (code === 'EMESSAGE') {
    return 'MAIL_MESSAGE_REJECTED';
  }
  return null;
}

/**
 * 出错的是程序自身或本机数据库，与邮件服务器无关。
 * 协议库只抛普通的 Error；fetch 连不上时虽然也是 TypeError，但会在 cause 里写明网络原因。
 */
function isInternalFault(error: MailProtocolError): boolean {
  const isRuntimeFault = RUNTIME_FAULT_TYPES.some((faultType) => error instanceof faultType) && error.cause === undefined;
  return isRuntimeFault || DATABASE_CODE_PATTERN.test(toText(error.code));
}

function classify(error: MailProtocolError): { code: ErrorCode; message?: string } {
  const code = toText(error.code);
  const reply = extractServerReply(error);

  if (error.authenticationFailed === true || code === 'EAUTH') {
    return mapAuthenticationFailure(reply || toText(error.message));
  }
  // 登录之后才报“未开启 IMAP”“不安全登录”的服务商，不会带认证失败标记
  const lateAuthenticationRule = AUTH_RESPONSE_RULES.find(
    ({ pattern, code: ruleCode }) => ruleCode !== 'MAIL_RATE_LIMITED' && pattern.test(reply),
  );
  if (lateAuthenticationRule) {
    return mapAuthenticationFailure(reply);
  }
  const smtpRejection = mapSmtpRejection(error);
  if (smtpRejection) {
    return { code: smtpRejection };
  }
  if (isTlsFailure(error)) {
    return { code: 'MAIL_TLS_FAILED' };
  }
  if (code === 'ETHROTTLE' || RATE_LIMIT_PATTERN.test(reply)) {
    return { code: 'MAIL_RATE_LIMITED' };
  }
  if (TIMEOUT_CODES.has(code)) {
    return { code: 'MAIL_CONNECTION_TIMEOUT' };
  }
  if (NETWORK_CODES.has(code)) {
    return { code: 'MAIL_NETWORK_UNREACHABLE' };
  }
  if (code === INCOMPLETE_DOWNLOAD_CODE) {
    return { code: 'MAIL_DOWNLOAD_INTERRUPTED' };
  }
  return { code: isInternalFault(error) ? 'INTERNAL_ERROR' : 'MAIL_SERVER_ERROR' };
}

/** 把协议库抛出的任意错误收敛为统一错误码，界面据此给出下一步指引 */
export function mapMailError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof AggregateError && error.errors.length > 0) {
    return mapMailError(error.errors[0]);
  }
  const protocolError: MailProtocolError =
    typeof error === 'object' && error !== null ? (error as MailProtocolError) : { message: String(error) };
  const { code, message } = classify(protocolError);
  return new AppError(code, {
    ...(message ? { message } : {}),
    detail: toDetail(protocolError),
    cause: error,
  });
}

const CONNECTIVITY_CODES: ReadonlySet<ErrorCode> = new Set([
  'MAIL_NETWORK_UNREACHABLE',
  'MAIL_CONNECTION_TIMEOUT',
  'MAIL_TLS_FAILED',
  'MAIL_SMTP_BLOCKED',
]);

/** 换一个端口或稍后重试可能恢复的错误 */
export function isConnectivityFailure(error: AppError): boolean {
  return CONNECTIVITY_CODES.has(error.code);
}

/** 域名查不到说明地址有误或断网，与端口是否放行无关 */
const NAME_LOOKUP_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EDNS']);

/**
 * 收信服务器此刻连得上、发信服务器却连不上时，换成更准确的说法。
 * 不少代理节点与公司网络只封禁发信端口，此时笼统地提示“检查网络”会把用户引向错误的方向。
 */
export function explainBlockedSmtp(failure: AppError): AppError {
  const cause = failure.cause as MailProtocolError | undefined;
  if (!isConnectivityFailure(failure) || NAME_LOOKUP_CODES.has(toText(cause?.code))) {
    return failure;
  }
  return new AppError('MAIL_SMTP_BLOCKED', { detail: failure.detail, cause: failure });
}

/** 内容取到一半断开，换一条连接接着取可能恢复 */
export function isTransferInterruption(error: AppError): boolean {
  return error.code === 'MAIL_DOWNLOAD_INTERRUPTED' || isConnectivityFailure(error);
}

const CREDENTIAL_CODES: ReadonlySet<ErrorCode> = new Set([
  'MAIL_AUTH_FAILED',
  'MAIL_SERVICE_DISABLED',
  'OAUTH_GRANT_EXPIRED',
  'OAUTH_CLIENT_MISSING',
]);

/** 必须由用户处理的错误；继续自动重试只会让服务商锁定账户 */
export function requiresUserAction(error: AppError): boolean {
  return CREDENTIAL_CODES.has(error.code);
}

import { PRODUCT_NAME } from '../brand.ts';

/**
 * 全项目唯一的错误码表。
 * 后端抛出 AppError 时只引用错误码，HTTP 状态与默认文案都从这里取，前端按错误码决定后续引导。
 */
interface ErrorDefinition {
  httpStatus: number;
  message: string;
}

export const ERROR_DEFINITIONS = {
  VALIDATION_FAILED: { httpStatus: 400, message: '提交的内容不完整或格式不正确' },
  SESSION_REQUIRED: { httpStatus: 401, message: `会话已失效，请重新打开 ${PRODUCT_NAME}` },
  REQUEST_FORBIDDEN: { httpStatus: 403, message: '请求来源不受信任' },
  RESOURCE_NOT_FOUND: { httpStatus: 404, message: '请求的内容不存在' },
  ACCOUNT_NOT_FOUND: { httpStatus: 404, message: '账户不存在或已被移除' },
  FOLDER_NOT_FOUND: { httpStatus: 404, message: '文件夹不存在或已被移除' },
  MESSAGE_NOT_FOUND: { httpStatus: 404, message: '邮件不存在，可能已被移动或删除' },
  ATTACHMENT_NOT_FOUND: { httpStatus: 404, message: '附件不存在' },
  DRAFT_NOT_FOUND: { httpStatus: 404, message: '草稿不存在或已经发出' },
  ACCOUNT_ALREADY_EXISTS: { httpStatus: 409, message: '这个邮箱已经添加过了' },
  DRAFT_NOT_EDITABLE: { httpStatus: 409, message: '邮件正在发送，暂时不能修改' },
  SEND_NOT_CANCELLABLE: { httpStatus: 409, message: '邮件已经发出，无法撤回' },
  OPERATION_NOT_REVERSIBLE: { httpStatus: 409, message: '操作已经同步到服务器，无法撤销' },
  ATTACHMENT_TOO_LARGE: { httpStatus: 413, message: '附件总大小超过上限' },
  RECIPIENT_REQUIRED: { httpStatus: 422, message: '请至少填写一位收件人' },
  RECIPIENT_INVALID: { httpStatus: 422, message: '收件人地址格式不正确' },
  SERVER_ENDPOINT_REQUIRED: { httpStatus: 422, message: '没有找到服务器地址，请手动填写 IMAP 和 SMTP' },
  INSECURE_ENDPOINT_REJECTED: { httpStatus: 422, message: '公网服务器必须使用 TLS 或 STARTTLS 加密' },

  MAIL_AUTH_FAILED: { httpStatus: 422, message: '邮箱地址或授权码不正确' },
  MAIL_SERVICE_DISABLED: { httpStatus: 422, message: '邮箱后台还没有开启 IMAP/SMTP 服务' },
  MAIL_SMTP_AUTH_DISABLED: { httpStatus: 422, message: '微软关闭了这个邮箱的 SMTP 发信权限' },
  MAIL_NETWORK_UNREACHABLE: { httpStatus: 502, message: '连接不上邮件服务器，请检查网络或代理' },
  MAIL_CONNECTION_TIMEOUT: { httpStatus: 504, message: '邮件服务器响应超时' },
  MAIL_TLS_FAILED: { httpStatus: 502, message: '无法与邮件服务器建立加密连接' },
  MAIL_SMTP_BLOCKED: { httpStatus: 502, message: '收信正常，但连不上发信服务器，多半是当前网络或代理拦截了发信端口' },
  MAIL_API_DISABLED: { httpStatus: 409, message: '这个 Google 项目还没有启用 Gmail API' },
  MAIL_RATE_LIMITED: { httpStatus: 429, message: '邮件服务器限制了请求频率，稍后会自动重试' },
  MAIL_RECIPIENT_REJECTED: { httpStatus: 422, message: '收件人地址被服务器拒收' },
  MAIL_MESSAGE_REJECTED: { httpStatus: 422, message: '邮件被服务器拒收' },
  MAIL_DOWNLOAD_INTERRUPTED: { httpStatus: 502, message: '下载中断，没有取到完整的内容，请重试' },
  MAIL_SERVER_ERROR: { httpStatus: 502, message: '邮件服务器返回了错误' },
  DELIVERY_UNCERTAIN: { httpStatus: 409, message: '发送过程被中断，请先到“已发送”确认是否寄出' },

  OAUTH_CLIENT_MISSING: { httpStatus: 409, message: '还没有填写授权登录需要的应用 ID' },
  OAUTH_AUTHORIZATION_FAILED: { httpStatus: 422, message: '授权没有完成' },
  OAUTH_GRANT_EXPIRED: { httpStatus: 410, message: '授权已过期，请重新授权' },

  AI_NOT_CONFIGURED: { httpStatus: 409, message: '还没有连接 AI 服务' },
  AI_ENDPOINT_INVALID: { httpStatus: 422, message: '接口地址无效。公网地址必须以 https:// 开头，http:// 只能用于本机' },
  AI_MODEL_REQUIRED: { httpStatus: 422, message: '没有取得可用的模型，请手动填写模型名称' },
  AI_KEY_REJECTED: { httpStatus: 422, message: 'API Key 不正确或已失效' },
  AI_ACCESS_DENIED: { httpStatus: 422, message: 'AI 服务拒绝了访问，可能是所在地区受限，或账号没有开通这个模型' },
  AI_QUOTA_EXHAUSTED: { httpStatus: 422, message: 'AI 服务的余额或额度已用完，请到服务后台充值' },
  AI_MODEL_UNAVAILABLE: { httpStatus: 422, message: '这个模型不存在、已下线或没有开通，请换一个模型' },
  AI_INPUT_TOO_LONG: { httpStatus: 413, message: '内容超出了这个模型一次能读的长度，请换一个上下文更长的模型' },
  AI_CONTENT_REFUSED: { httpStatus: 422, message: 'AI 服务的内容审核没有通过这封邮件' },
  AI_RATE_LIMITED: { httpStatus: 429, message: '请求太频繁，被 AI 服务限流，请稍后再试' },
  AI_SERVICE_UNREACHABLE: { httpStatus: 502, message: '连接不上 AI 服务，请检查网络或代理' },
  AI_RESPONSE_TIMEOUT: { httpStatus: 504, message: 'AI 服务长时间没有回应，请重试' },
  AI_REQUEST_REJECTED: { httpStatus: 422, message: 'AI 服务不接受这次请求，请换一个模型试试' },
  AI_SERVICE_ERROR: { httpStatus: 502, message: 'AI 服务返回了错误' },
  AI_RESPONSE_EMPTY: { httpStatus: 502, message: 'AI 没有给出有效的内容，请重试或换一个模型' },
  MESSAGE_HAS_NO_TEXT: { httpStatus: 422, message: '这封邮件没有可以处理的文字' },

  INTERNAL_ERROR: { httpStatus: 500, message: '程序内部错误，请查看日志' },
} as const satisfies Record<string, ErrorDefinition>;

export type ErrorCode = keyof typeof ERROR_DEFINITIONS;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_DEFINITIONS, value);
}

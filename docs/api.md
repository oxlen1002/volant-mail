# 接口说明

接口只供本机界面使用，前缀为 `/api`，只监听本机回环地址，窗口经 `localhost` 访问。请求与响应的类型定义在 [`packages/shared/src/contracts`](../packages/shared/src/contracts)，前后端共用同一份。

## 约定

**会话**：启动时生成随机令牌，写在启动地址 `/launch?token=…` 里。访问它会得到 HttpOnly 的会话 Cookie，之后的请求都凭它放行。除 `/api/health` 外的接口都需要会话；所有请求都会校验 `Host` 与 `Origin`。

**成功**：

```json
{ "code": "OK", "data": {}, "requestId": "3f2a9c1e" }
```

**失败**：HTTP 状态码与错误码一一对应。`message` 可以直接展示，`detail` 是服务器的原始回复或字段校验信息，供“查看详情”使用。

```json
{
  "code": "MAIL_AUTH_FAILED",
  "message": "邮箱地址或授权码不正确",
  "detail": "NO [AUTHENTICATIONFAILED] Invalid credentials",
  "requestId": "3f2a9c1e"
}
```

**时间**一律为毫秒时间戳。**参数**由 TypeBox 校验，缺少必填项或类型不符会得到 `VALIDATION_FAILED`；契约以外的字段会被忽略。

## 账户

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/accounts` | 账户列表，含连接状态与失败原因 |
| POST | `/accounts/discover` | 根据邮箱地址识别服务商与服务器 |
| POST | `/accounts` | 验证收发登录后添加账户，返回 201；进度经 `account.setup-progress` 推送 |
| PATCH | `/accounts/:id` | 修改显示名称、签名、代理、排序、服务器 |
| PUT | `/accounts/:id/credential` | 更换授权码，验证通过才保存 |
| POST | `/accounts/:id/sync` | 立即同步；离线时马上重连 |
| DELETE | `/accounts/:id` | 移除账户，只删除本机数据 |
| PUT | `/accounts/:id/outgoing-channel` | 更换发信方式，见下；确认新的方式可用才保存 |
| GET | `/accounts/:id/web-send-authorization` | 是否已授权走 HTTPS 接口发信，以及登记过的 Google 应用 ID |
| POST | `/oauth/microsoft/start` | 开始微软授权，返回授权地址；结果经 `oauth.completed` 推送 |
| POST | `/oauth/google/start` | 开始 Google 授权，用于通过 Gmail 接口发信；同上 |

添加账户的请求体：

```json
{
  "setupId": "b1c7…",
  "email": "name@163.com",
  "displayName": "林舟",
  "providerId": "netease-163",
  "serverProfileId": "default",
  "servers": null,
  "loginName": null,
  "credential": { "kind": "password", "password": "授权码" },
  "useProxy": false,
  "allowReceiveOnly": false
}
```

`servers` 与 `loginName` 只在手动填写服务器时使用。微软账户的 `credential` 为 `{ "kind": "oauth2", "grantId": "…" }`，令牌本身不经过前端。

**发信方式**（`outgoingChannel`）有三种：`smtp`、`graph`（Microsoft Graph，仅 Outlook）、`gmail-api`（仅 Gmail）。改用后两种之前需要先授权：

```json
{ "accountId": "7e21…", "application": { "clientId": "….apps.googleusercontent.com", "clientSecret": "…" } }
```

这是 `/oauth/google/start` 的请求体。`application` 是用户自己在 Google 登记的应用，为 `null` 时沿用上次保存的；密钥只进不出，读取时只返回应用 ID。授权完成后账户自动改用新的方式，不需要再调用 `outgoing-channel`。

## 文件夹与邮件

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/folders` | 全部账户的文件夹与未读数 |
| GET | `/messages` | 邮件列表，见下 |
| GET | `/messages/:id` | 正文、收件人、附件信息；未缓存时向服务器取 |
| GET | `/messages/:id/thread` | 同一话题的往来邮件，按时间升序 |
| GET | `/messages/:id/attachments/:attachmentId/content` | 附件内容；`?download=true` 强制下载 |
| GET | `/messages/:id/source` | 下载原始邮件（.eml） |
| POST | `/messages/refresh` | 向服务器确认某个视图有没有变化 |
| POST | `/messages/load-older` | 取更早的一页 |
| POST | `/messages/remote-search` | 在服务器上搜索，命中的邮件会补进本机 |
| POST | `/messages/flags` | 标记已读、星标 |
| POST | `/messages/mark-all-read` | 把整个视图标为已读 |
| POST | `/messages/move` | 移动到某个角色（归档、已删除…）或具体文件夹 |
| POST | `/messages/delete` | 从服务器彻底删除 |
| DELETE | `/operations/:batchId` | 撤销期内撤回一批移动或删除 |

`GET /messages` 的参数：

| 参数 | 说明 |
| --- | --- |
| `scope` | 必填。`inbox`、`unread`、`starred`、`sent`、`drafts`、`archive`、`junk`、`trash`、`all-mail` 为跨账户的聚合视图；`folder` 为单个文件夹 |
| `folderId` | `scope=folder` 时必填 |
| `accountId` | 只看某个账户 |
| `filter` | `all`（默认）、`unread`、`starred`、`attachments` |
| `search` | 搜索语句，语法见 [README](../README.md#搜索) |
| `cursor`、`limit` | 游标分页，每页最多 100 |

返回 `{ items, nextCursor, hasOlderOnServer }`。`nextCursor` 为 `null` 且 `hasOlderOnServer` 为 `true` 时，说明本机已到底、服务器上还有更早的邮件，应调用 `/messages/load-older`。

移动与删除返回撤销凭证：

```json
{ "batchId": "9d0e…", "affectedCount": 3, "undoUntil": 1782110406000 }
```

## 草稿与发送

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/drafts` | 本机草稿，以及排队、发送中、发送失败的邮件 |
| POST | `/drafts` | 新建，返回 201；`mode` 为 `new`、`reply`、`reply-all`、`forward`、`edit`，收件人与引用由服务端填好 |
| GET、PATCH、DELETE | `/drafts/:id` | 读取、保存、删除 |
| POST | `/drafts/:id/attachments` | 上传附件（multipart，单个文件）；`?inline=true` 为正文内嵌图片 |
| GET | `/drafts/:id/attachments/:attachmentId/content` | 附件内容 |
| DELETE | `/drafts/:id/attachments/:attachmentId` | 移除附件 |
| POST | `/drafts/:id/send` | 进入排队，撤回期结束后寄出 |
| POST | `/drafts/:id/cancel-send` | 撤回，回到编辑状态 |

状态流转：`editing → queued → sending →（寄出后删除）`，失败时为 `failed`，修改后可再次发送。

## AI 总结与翻译

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/ai/settings` | 已连接的服务与当前使用的那一个。密钥只返回“有没有”，不返回内容 |
| PUT | `/ai/connections/:serviceId` | 验证通过后保存并启用；验证时会让模型实际回答一次 |
| DELETE | `/ai/connections/:serviceId` | 移除连接与密钥；正在使用时改用最近配置过的另一个 |
| POST | `/ai/connections/:serviceId/activate` | 切换当前使用的服务 |
| GET | `/ai/connections/:serviceId/models` | 账号可用的对话模型 |
| POST | `/messages/:id/summary` | 总结一封邮件及其往来，流式返回 |
| POST | `/messages/:id/translation` | 按段翻译正文，流式返回 |

`serviceId` 取自 [`ai-service-catalog.ts`](../packages/shared/src/ai/ai-service-catalog.ts)。保存连接的请求体：

```json
{ "apiKey": "…", "baseUrl": "https://api.deepseek.com", "model": null, "useProxy": false }
```

`apiKey` 为 `null` 时沿用已保存的密钥，但换到另一台服务器的地址时必须重新填写，避免把密钥发给别人。`model` 为 `null` 时由后端从可用模型里推荐。

两个流式接口返回 `application/x-ndjson`，每行一个事件；请求断开即停止生成，不再消耗额度。开始输出之前的错误按普通接口的格式返回，之后的错误以 `failed` 事件给出：

```text
总结  {"type":"started","serviceName":"DeepSeek","model":"…","messageCount":3,"isTruncated":false}
      {"type":"delta","text":"周牧请你"}  …  {"type":"completed","createdAt":1782110406000}
翻译  {"type":"segment","index":0,"text":"译文"}  …  {"type":"completed","missingCount":0}
```

翻译的 `segments` 由界面从正文里按段取出，行内样式与链接用占位标记表示，译文按 `index` 填回原位，排版因此保持不变。

## 系统

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 存活检查，返回版本号，无需会话 |
| GET | `/events` | 事件流（SSE） |
| GET | `/system/info` | 版本、数据位置、缓存数量、主密钥保存方式，以及是否由桌面程序启动 |
| POST | `/system/open-external` | 用系统浏览器打开网址，只接受 http(s) |
| DELETE | `/system/body-cache` | 清空已缓存的正文、总结与译文 |
| POST | `/desktop/requests/claim` | 领取用户在托盘或系统通知上的操作：写信，或打开某封邮件；没有时返回 `null`。每个只交出一次，一分钟后作废 |
| GET、PATCH | `/preferences` | 读取、修改偏好 |
| GET | `/contacts/suggest?keyword=` | 收件人补全 |
| POST | `/trusted-senders` | 信任发件人，之后直接显示图片 |

不带 `/api` 前缀的还有 `/launch`（换取会话）与 `/oauth/callback`（微软与 Google 的授权回调）。

## 事件

`GET /api/events` 以 `data: <JSON>` 推送，类型定义见 [`server-event.ts`](../packages/shared/src/contracts/server-event.ts)。断线期间的事件不补发，重新连上后应整体刷新一次。

| 事件 | 何时发生 |
| --- | --- |
| `account.updated`、`account.removed` | 账户资料或连接状态变化、账户被移除 |
| `account.setup-progress` | 添加账户时，收信、发信、文件夹三步的进展 |
| `folders.changed` | 文件夹结构或未读数变化 |
| `messages.changed` | 某个文件夹的邮件有变化 |
| `messages.received` | 收到新邮件，用于系统通知；断线或休眠期间到达、重新连上后补收的也算 |
| `draft.updated`、`draft.removed` | 草稿或发送状态变化 |
| `draft.sent` | 已寄出；附带被拒收的收件人 |
| `operation.failed` | 某项操作被服务器拒绝，已恢复本地显示 |
| `desktop.requested` | 用户在托盘或系统通知上有操作，等着界面领取 |
| `oauth.completed` | 微软或 Google 授权完成或失败 |

## 错误码

| 错误码 | HTTP | 默认文案 |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | 提交的内容不完整或格式不正确 |
| `SESSION_REQUIRED` | 401 | 会话已失效，请重新打开 Volant Mail |
| `REQUEST_FORBIDDEN` | 403 | 请求来源不受信任 |
| `RESOURCE_NOT_FOUND` | 404 | 请求的内容不存在 |
| `ACCOUNT_NOT_FOUND` | 404 | 账户不存在或已被移除 |
| `FOLDER_NOT_FOUND` | 404 | 文件夹不存在或已被移除 |
| `MESSAGE_NOT_FOUND` | 404 | 邮件不存在，可能已被移动或删除 |
| `ATTACHMENT_NOT_FOUND` | 404 | 附件不存在 |
| `DRAFT_NOT_FOUND` | 404 | 草稿不存在或已经发出 |
| `ACCOUNT_ALREADY_EXISTS` | 409 | 这个邮箱已经添加过了 |
| `DRAFT_NOT_EDITABLE` | 409 | 邮件正在发送，暂时不能修改 |
| `SEND_NOT_CANCELLABLE` | 409 | 邮件已经发出，无法撤回 |
| `OPERATION_NOT_REVERSIBLE` | 409 | 操作已经同步到服务器，无法撤销 |
| `ATTACHMENT_TOO_LARGE` | 413 | 附件总大小超过上限 |
| `RECIPIENT_REQUIRED` | 422 | 请至少填写一位收件人 |
| `RECIPIENT_INVALID` | 422 | 收件人地址格式不正确 |
| `SERVER_ENDPOINT_REQUIRED` | 422 | 没有找到服务器地址，请手动填写 IMAP 和 SMTP |
| `INSECURE_ENDPOINT_REJECTED` | 422 | 公网服务器必须使用 TLS 或 STARTTLS 加密 |
| `MAIL_AUTH_FAILED` | 422 | 邮箱地址或授权码不正确 |
| `MAIL_SERVICE_DISABLED` | 422 | 邮箱后台还没有开启 IMAP/SMTP 服务 |
| `MAIL_SMTP_AUTH_DISABLED` | 422 | 微软关闭了这个邮箱的 SMTP 发信权限 |
| `MAIL_NETWORK_UNREACHABLE` | 502 | 连接不上邮件服务器，请检查网络或代理 |
| `MAIL_CONNECTION_TIMEOUT` | 504 | 邮件服务器响应超时 |
| `MAIL_TLS_FAILED` | 502 | 无法与邮件服务器建立加密连接 |
| `MAIL_SMTP_BLOCKED` | 502 | 收信正常，但连不上发信服务器，多半是当前网络或代理拦截了发信端口 |
| `MAIL_API_DISABLED` | 409 | 这个 Google 项目还没有启用 Gmail API |
| `MAIL_RATE_LIMITED` | 429 | 邮件服务器限制了请求频率，稍后会自动重试 |
| `MAIL_RECIPIENT_REJECTED` | 422 | 收件人地址被服务器拒收 |
| `MAIL_MESSAGE_REJECTED` | 422 | 邮件被服务器拒收 |
| `MAIL_DOWNLOAD_INTERRUPTED` | 502 | 下载中断，没有取到完整的内容，请重试 |
| `MAIL_SERVER_ERROR` | 502 | 邮件服务器返回了错误 |
| `DELIVERY_UNCERTAIN` | 409 | 发送过程被中断，请先到“已发送”确认是否寄出 |
| `OAUTH_CLIENT_MISSING` | 409 | 还没有填写授权登录需要的应用 ID |
| `OAUTH_AUTHORIZATION_FAILED` | 422 | 授权没有完成 |
| `OAUTH_GRANT_EXPIRED` | 410 | 授权已过期，请重新授权 |
| `AI_NOT_CONFIGURED` | 409 | 还没有连接 AI 服务 |
| `AI_ENDPOINT_INVALID` | 422 | 接口地址无效。公网地址必须以 https:// 开头，http:// 只能用于本机 |
| `AI_MODEL_REQUIRED` | 422 | 没有取得可用的模型，请手动填写模型名称 |
| `AI_KEY_REJECTED` | 422 | API Key 不正确或已失效 |
| `AI_ACCESS_DENIED` | 422 | AI 服务拒绝了访问，可能是所在地区受限，或账号没有开通这个模型 |
| `AI_QUOTA_EXHAUSTED` | 422 | AI 服务的余额或额度已用完，请到服务后台充值 |
| `AI_MODEL_UNAVAILABLE` | 422 | 这个模型不存在、已下线或没有开通，请换一个模型 |
| `AI_INPUT_TOO_LONG` | 413 | 内容超出了这个模型一次能读的长度，请换一个上下文更长的模型 |
| `AI_CONTENT_REFUSED` | 422 | AI 服务的内容审核没有通过这封邮件 |
| `AI_RATE_LIMITED` | 429 | 请求太频繁，被 AI 服务限流，请稍后再试 |
| `AI_SERVICE_UNREACHABLE` | 502 | 连接不上 AI 服务，请检查网络或代理 |
| `AI_RESPONSE_TIMEOUT` | 504 | AI 服务长时间没有回应，请重试 |
| `AI_REQUEST_REJECTED` | 422 | AI 服务不接受这次请求，请换一个模型试试 |
| `AI_SERVICE_ERROR` | 502 | AI 服务返回了错误 |
| `AI_RESPONSE_EMPTY` | 502 | AI 没有给出有效的内容，请重试或换一个模型 |
| `MESSAGE_HAS_NO_TEXT` | 422 | 这封邮件没有可以处理的文字 |
| `INTERNAL_ERROR` | 500 | 程序内部错误，请查看日志 |

以下两种由界面自己产生，不会出现在接口响应里：`SERVICE_UNREACHABLE`（本机服务没有响应）、`REQUEST_TIMEOUT`（等待超过 90 秒）。

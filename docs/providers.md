# 邮箱服务商说明

所有服务商的差异都写在一个地方：[`packages/shared/src/providers/provider-catalog.ts`](../packages/shared/src/providers/provider-catalog.ts)。前端用它展示邮票与步骤，后端用它决定怎么连接、怎么兼容。

## 服务器地址

下表由目录数据生成。可以随时对真实服务器复核，只连接、不登录：

```powershell
npm run probe:providers
```

只查其中几家，或经代理检查：

```powershell
npm run probe:providers -- gmail qq --proxy=socks5://127.0.0.1:7890
```

| 邮箱 | 线路 | 收信 | 发信（按顺序尝试） | 自动识别 |
| --- | --- | --- | --- | --- |
| Gmail | Google | `imap.gmail.com` 993 TLS | `smtp.gmail.com` 465 TLS，587 STARTTLS | `gmail.com` `googlemail.com`；MX：`l.google.com` `googlemail.com` `smtp.google.com` |
| QQ 邮箱 | QQ 邮箱 | `imap.qq.com` 993 TLS | `smtp.qq.com` 465 TLS，587 STARTTLS | `qq.com` `foxmail.com` `vip.qq.com` |
| 网易 163 邮箱 | 163.com | `imap.163.com` 993 TLS | `smtp.163.com` 465 TLS，994 TLS | `163.com` |
|  | yeah.net | `imap.yeah.net` 993 TLS | `smtp.yeah.net` 465 TLS，994 TLS | `yeah.net` |
|  | VIP 163 | `imap.vip.163.com` 993 TLS | `smtp.vip.163.com` 465 TLS，994 TLS | `vip.163.com` |
| 网易 126 邮箱 | 126.com | `imap.126.com` 993 TLS | `smtp.126.com` 465 TLS，994 TLS | `126.com` |
|  | VIP 126 | `imap.vip.126.com` 993 TLS | `smtp.vip.126.com` 465 TLS，994 TLS | `vip.126.com` |
| iCloud Mail | iCloud | `imap.mail.me.com` 993 TLS | `smtp.mail.me.com` 587 STARTTLS | `icloud.com` `me.com` `mac.com`；MX：`mail.icloud.com` |
| Outlook / Hotmail | 个人邮箱 | `outlook.office365.com` 993 TLS | `smtp-mail.outlook.com` 587 STARTTLS | `outlook.com` `hotmail.com` `live.com` `msn.com` `live.cn` `outlook.jp` `hotmail.co.uk` |
|  | Microsoft 365 | `outlook.office365.com` 993 TLS | `smtp.office365.com` 587 STARTTLS | `onmicrosoft.com`；MX：`mail.protection.outlook.com` `mx.microsoft` |
| Fastmail | Fastmail | `imap.fastmail.com` 993 TLS | `smtp.fastmail.com` 465 TLS，587 STARTTLS | `fastmail.com` `fastmail.fm` `fastmail.cn`；MX：`messagingengine.com` |
| Yahoo Mail | Yahoo | `imap.mail.yahoo.com` 993 TLS | `smtp.mail.yahoo.com` 465 TLS，587 STARTTLS | `yahoo.com` `ymail.com` `rocketmail.com` `yahoo.com.hk` `yahoo.com.tw` `yahoo.co.uk`；MX：`yahoodns.net` |
| Yandex Mail | Yandex | `imap.yandex.com` 993 TLS | `smtp.yandex.com` 465 TLS，587 STARTTLS | `yandex.com` `yandex.ru` `ya.ru` `yandex.by` `yandex.kz`；MX：`mx.yandex.net` `mx.yandex.ru` |
| 腾讯企业邮箱 | 国内线路 | `imap.exmail.qq.com` 993 TLS | `smtp.exmail.qq.com` 465 TLS | MX：`mxbiz1.qq.com` `mxbiz2.qq.com` |
|  | 海外线路 | `hwimap.exmail.qq.com` 993 TLS | `hwsmtp.exmail.qq.com` 465 TLS | 手动选择 |
| 阿里企业邮箱 | 国内企业邮 | `imap.qiye.aliyun.com` 993 TLS | `smtp.qiye.aliyun.com` 465 TLS，587 STARTTLS | MX：`qiye.aliyun.com` `mxhichina.com` |
|  | 新加坡企业邮 | `imap.sg.aliyun.com` 993 TLS | `smtp.sg.aliyun.com` 465 TLS | MX：`sg.aliyun.com` |
|  | 阿里云个人邮箱 | `imap.aliyun.com` 993 TLS | `smtp.aliyun.com` 465 TLS | `aliyun.com` |
| 飞书企业邮箱 | 飞书 | `imap.feishu.cn` 993 TLS | `smtp.feishu.cn` 465 TLS，587 STARTTLS | MX：`feishu.cn` |
|  | Lark 国际版 | `imap.larksuite.com` 993 TLS | `smtp.larksuite.com` 465 TLS，587 STARTTLS | MX：`larksuite.com` |
| Zoho Mail | 国际个人版 | `imap.zoho.com` 993 TLS | `smtp.zoho.com` 465 TLS，587 STARTTLS | `zoho.com` `zohomail.com` |
|  | 国际组织版 | `imappro.zoho.com` 993 TLS | `smtppro.zoho.com` 465 TLS，587 STARTTLS | MX：`zoho.com` |
|  | 中国个人版 | `imap.zoho.com.cn` 993 TLS | `smtp.zoho.com.cn` 465 TLS，587 STARTTLS | `zohomail.cn` `zoho.com.cn` |
|  | 中国组织版 | `imappro.zoho.com.cn` 993 TLS | `smtppro.zoho.com.cn` 465 TLS，587 STARTTLS | MX：`zoho.com.cn` |
|  | 欧洲组织版 | `imappro.zoho.eu` 993 TLS | `smtppro.zoho.eu` 465 TLS，587 STARTTLS | `zohomail.eu` `zoho.eu`；MX：`zoho.eu` |

自己的域名（例如 `name@company.com`）会先查询 MX 记录，认出托管在哪一家；认不出时查询 SRV 记录，再试探 `imap.`、`mail.`、`smtp.` 等常见主机名；仍然没有结果才需要手动填写。

## 各家的特殊之处

| 邮箱 | 情况 | 这里的处理 |
| --- | --- | --- |
| 网易 163 / 126 | 登录后必须发送 ID 命令，否则打开收件箱返回 Unsafe Login | 登录后自动补发 |
| 网易 163 / 126 | 不支持推送，`NOOP` 也不保证带回新邮件 | 改为定时重新打开收件箱（90 秒） |
| 网易 163 / 126 | 打开文件夹、查询状态时都不报告下一封邮件的编号（UIDNEXT） | 收件箱照常逐封核对，其他文件夹看邮件数量有没有变化，打开时再逐封核对；“全部已读”以已经收到的最新一封为界 |
| 网易各域名 | 发信没有开放 587 | 备用端口使用 994 |
| QQ 邮箱 | 按 Message-ID 搜索不可靠 | 检查“已发送”里有没有副本时，逐封比对最近的信头 |
| iCloud Mail | 收信用户名是 @ 之前的部分，发信用完整地址 | 依次尝试两种写法 |
| Yandex Mail | 部分账户只认 @ 之前的用户名 | 同上 |
| Outlook | 只接受 OAuth2，且只认主邮箱地址，不认别名 | 授权后以微软确认的地址登录 |
| Outlook / Microsoft 365 | 可能单独关闭 SMTP 发信（错误 5.7.139） | 引导补充一次授权，改用 Microsoft Graph 发信 |
| Gmail | 不少网络与代理放行收信，却拦截发信端口 465、587 | 确认收信服务器连得上之后，说明是发信端口被拦截，引导改用 Gmail 接口（HTTPS）发信 |
| Gmail 接口 | 每个客户端必须使用自己登记的应用；个人模式的应用只有登记它的账户能授权 | 应用按账户分别保存；每次授权都核对登录的是不是同一个账户 |
| Gmail、Outlook | 服务器自动把寄出的邮件存入“已发送” | 不再重复写入 |
| 其余各家 | 是否自动存档取决于用户在网页版的设置 | 先等服务器自己存，确实没有再补写 |
| 飞书 | 只声明了最基本的扩展 | 按标准能力工作，不依赖 CONDSTORE 等扩展 |
| 不支持 MOVE 的服务器 | 网易、阿里等 | 用“复制 + 标记删除 + 清除”代替 |

## 登录不上怎么办

界面会给出原因和下一步，点“查看详情”可以看到服务器的原始回复。

| 提示 | 通常的原因 |
| --- | --- |
| 邮箱地址或授权码不正确 | 填了网页登录密码；或授权码已被重置。绝大多数服务商需要另外生成授权码 |
| 邮箱后台还没有开启 IMAP/SMTP 服务 | 在网页版打开开关；企业邮箱可能需要管理员先允许 |
| 连接不上邮件服务器 | 所在网络封禁了邮件端口，或该服务商需要代理 |
| 收信正常，但连不上发信服务器 | 当前网络或代理拦截了发信端口。换一条线路；Gmail 与 Outlook 也可以在“设置 → 账户 → 发信方式”改用 HTTPS 发信 |
| 微软关闭了这个邮箱的 SMTP 发信权限 | 按提示补充授权，改用 Graph 发信 |
| 这个 Google 项目还没有启用 Gmail API | 点“打开启用页面”，启用后等一两分钟，再点“重新检测” |

发信端口不通时可以选择“先只收信”，换到其他网络后会自动恢复。

## 新增一家服务商

1. 在 [`provider-types.ts`](../packages/shared/src/providers/provider-types.ts) 的 `PROVIDER_IDS` 里加上编号。
2. 在 [`provider-catalog.ts`](../packages/shared/src/providers/provider-catalog.ts) 追加一项：名称、授权方式、获取步骤、服务器线路。与标准协议不同的地方写进 `traits`。
3. 在 [`stamp-designs.ts`](../apps/web/src/constants/stamp-designs.ts) 为它设计一枚邮票；漏掉时类型检查会报错。
4. 运行 `npm run probe:providers -- <编号>` 核对地址，再运行 `npm test`。

## 资料来源

**Microsoft**
[IMAP/SMTP 使用 OAuth](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth) ·
[回调地址规则](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url) ·
[Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0) ·
[Outlook.com 服务器设置](https://support.microsoft.com/zh-cn/outlook/pop-imap-and-smtp-settings-for-outlook-com) ·
[5.7.139 的讨论](https://learn.microsoft.com/en-us/answers/questions/5986434/exchange-online-outlook-com-smtp-oauth2-xoauth2-se)

**Google**
[应用专用密码](https://support.google.com/accounts/answer/185833?hl=zh-Hans) ·
[个人模式的应用](https://support.google.com/cloud/answer/15544987?hl=en) ·
[桌面应用的授权流程](https://developers.google.com/identity/protocols/oauth2/native-app) ·
[通过 Gmail 接口上传邮件](https://developers.google.com/workspace/gmail/api/guides/uploads) ·
[客户端的有效期](https://support.google.com/cloud/answer/15549257?hl=en)

**腾讯**
[QQ 邮箱授权码](https://help.mail.qq.com/detail/0/1087) ·
[企业邮箱客户端专用密码](https://service.exmail.qq.com/cgi-bin/help?subtype=1&id=28&no=1000564)

**网易**
[开启 IMAP 与授权码](https://help.mail.163.com/faqDetail.do?code=d7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac2a5feb28b66796d3b) ·
[Unsafe Login 与 ID 命令](https://github.com/pimalaya/himalaya/issues/651) ·
[不报告 UIDNEXT 的通信记录](https://github.com/maathimself/mailflow/issues/927)

**阿里云**
[三方客户端安全密码](https://help.aliyun.com/zh/document_detail/444269.html)

**飞书**
[第三方邮箱客户端](https://www.feishu.cn/hc/zh-CN/articles/902478147400) ·
[服务器地址](https://linkmao.cn/blog/feishu-mail-binding/)

**Apple**
[App 专用密码](https://support.apple.com/zh-cn/102654) ·
[iCloud 邮件服务器设置](https://support.apple.com/zh-cn/102525)

**Zoho**
[IMAP 设置](https://www.zoho.com/mail/help/imap-access.html) ·
[应用专用密码](https://www.zoho.com/accounts/help/appspecificpassword.html)

**Yandex**
[应用密码](https://yandex.com/support/id/en/authorization/app-passwords) ·
[邮件客户端设置](https://yandex.com/support/yandex-360/customers/mail/en/mobile-mail)

**Yahoo**
[应用密码](https://help.yahoo.com/kb/SLN15241.html) ·
[IMAP 设置](https://help.yahoo.com/kb/SLN4075.html)

**Fastmail**
[应用密码](https://www.fastmail.com/help/articles/360058752854/) ·
[服务器与端口](https://www.fastmail.help/hc/en-us/articles/1500000278342-Server-names-and-ports)

# 函达 · Volant Mail

轻量化的多账户邮件客户端。旧时公函常以“特此函达”收尾，意思是信已经送到你手上；英文名 Volant 意为“飞翔的”，标志是一封张开翅膀的信。

![收件箱与阅读区（浅色）](docs/images/mail-light.png)

| AI 总结 | AI 翻译（对照） |
| --- | --- |
| ![AI 总结](docs/images/ai-summary.png) | ![AI 翻译](docs/images/ai-translation.png) |

| 添加邮箱 | 深色模式下写信 |
| --- | --- |
| ![添加邮箱](docs/images/setup.png) | ![写信](docs/images/compose-dark.png) |

- **真的轻**：不打包浏览器，直接借用系统里的 Edge / Chrome 作为窗口；界面首屏压缩后约 175 KB，动画没有用任何动画库；打包成安装包也只有约 24 MB。
- **十四类邮箱**：Gmail、QQ、163、126、iCloud、Outlook、Fastmail、Yahoo、Yandex、腾讯企业邮、阿里企业邮、飞书、Zoho，以及任意标准 IMAP/SMTP 邮箱。
- **AI 总结与翻译**：一键看懂一长串往来，或按原来的排版翻译外文邮件。使用你自己的 API Key，支持 10 家云端服务、本机模型，以及任何兼容 OpenAI 接口的服务。
- **本地优先**：先显示本机缓存，再与服务器对账；断网时照常阅读、标记、归档、写信，恢复后自动补做。
- **后悔有药**：寄出后几秒内可以撤回，归档、删除、移动都能撤销。
- **不经过任何中转**：邮件由这台电脑直接向服务商收发，授权码加密保存在本机。

## 快速开始

需要 [Node.js](https://nodejs.org/) 24.12 或更高版本，以及系统里的 Edge 或 Chrome（没有也能用，会改用默认浏览器打开）。

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm start
```

想先看看效果、暂时不接入真实邮箱，可以运行离线体验。它会在本机模拟四个邮箱、一批示例邮件和一个 AI 服务，数据与正式环境完全分开（其中的 AI 回答是预先写好的样例）：

```powershell
npm run demo
```

在桌面放一个双击即用、不弹命令行窗口的快捷方式（仅 Windows）：

```powershell
npm run shortcut
```

关闭窗口后程序会自动退出，退出前会把还在排队的邮件发完。

### 打包成安装包

在 64 位 Windows 上运行：

```powershell
npm run package
```

`release` 里会生成两个文件，内容相同，选一个用即可。对方电脑都不需要装有 Node.js，也不需要管理员权限：

| 文件 | 适合 |
| --- | --- |
| `函达安装包.exe`（约 24 MB） | 长期使用。可以选安装位置，自动创建桌面与开始菜单快捷方式，能在“设置 → 应用”里卸载 |
| `函达.exe`（约 24 MB） | 免安装，双击即用 |

第一次打包不到两分钟，之后有缓存，约一分钟。命令会先生成两种成品，再在隔离的目录里把它们各完整使用一遍，安装包还会走完更新、卸载与重新安装，并确认没有权限、文件被占用等情况下能说清原因，全部通过才算成功。

**安装包**

| 选择位置 | 安装过程 |
| --- | --- |
| ![选择安装位置](docs/images/installer-start.png) | ![安装过程](docs/images/installer-flight.png) |

- **安装**：默认装到 `%LOCALAPPDATA%\Programs\Volant Mail`，约占 95 MB。
- **更新**：直接运行新的安装包。函达正在运行时，会先等它把手头的邮件发完再关闭；账户与邮件不受影响，旧版本的程序文件自动清理。
- **卸载**：默认保留账户与邮件，重新安装后可以接着用；勾选“同时删除这台电脑上的账户、邮件和草稿”则一并清空，包括系统凭据里的主密钥。安装目录里若有你自己放的文件，不会被删除。
- **不显示界面**：适合批量部署。安装失败时退出代码为 1，原因写在标准错误里；只是桌面快捷方式被安全软件拦下时仍算成功，同样会写明。卸载程序会立即返回，在后台完成。

| 参数 | 作用 |
| --- | --- |
| `函达安装包.exe --silent` | 直接安装或更新 |
| `--directory=<位置>` | 装到这个位置之下的 `Volant Mail` 目录 |
| `--no-desktop-shortcut` | 不创建桌面快捷方式，与 `--silent` 一起使用 |
| `卸载函达.exe --silent` | 直接卸载，保留账户与邮件 |
| `--remove-data` | 同时清空账户与邮件，与 `--silent` 一起使用 |

**免安装版**

- 首次运行会把程序文件解到 `%LOCALAPPDATA%\Volant Mail`，约占 95 MB，之后直接启动。
- 更新时先关掉正在运行的窗口，再用新的 exe 替换旧的，旧版本的程序文件会自动清理。
- 不再使用时，删除 exe 和 `%LOCALAPPDATA%\Volant Mail`；想连同账户与邮件一起清空，再删除用户目录下的 `.volant-mail`。

**两者都需要知道的**

- 账户与邮件保存在同一个位置，两种成品可以随时换着用。
- 内置的 Node.js 就是打包时这台电脑上的版本，升级 Node.js 后重新打包即可一并更新。
- 没有代码签名。自己电脑上生成的可以直接运行；经网络发给别人时，Windows 会提示“未知发布者”，需要点“更多信息 → 仍要运行”。
- 打包时会从 Node.js 官方仓库下载与版本对应的许可文本，和其余开源软件的许可一起放进成品。没有网络时可以加 `-- --offline`，只附链接，仅适合自己使用。

## 支持的邮箱

授权码都在各家自己的后台生成，添加邮箱时界面会给出步骤与直达链接。

| 邮箱 | 登录方式 | 需要先做的事 |
| --- | --- | --- |
| Gmail | 16 位应用密码 | 开启两步验证；中国大陆网络通常需要代理。能收不能发时，[改走 Gmail 接口](#gmail能收信但不能发信) |
| QQ 邮箱（qq.com / foxmail.com） | 16 位授权码 | 在“账号与安全”开启 IMAP/SMTP 服务 |
| 网易 163（含 yeah.net、VIP） | 客户端授权码 | 开启 IMAP/SMTP 并新增授权密码 |
| 网易 126（含 VIP） | 客户端授权码 | 同上 |
| iCloud Mail | App 专用密码 | 开启双重认证 |
| Outlook / Hotmail / Microsoft 365 | OAuth2 登录 | [登记一次应用 ID](#outlook登记一次应用-id)，并在网页版打开 IMAP 开关 |
| Fastmail | App Password | Basic 套餐不含 IMAP/SMTP |
| Yahoo Mail | 应用密码 | 在账户安全页生成 |
| Yandex Mail | 应用密码 | 在邮箱设置里允许 IMAP 与应用密码 |
| 腾讯企业邮箱（国内 / 海外线路） | 客户端专用密码 | 绑定微信并开启安全登录；未开启时可直接用邮箱密码 |
| 阿里企业邮箱（国内 / 新加坡 / 个人版） | 三方客户端安全密码 | 管理员允许三方客户端登录 |
| 飞书企业邮箱（含 Lark） | 第三方客户端专用密码 | 管理员开启第三方客户端 |
| Zoho Mail（国际 / 中国 / 欧洲） | 应用专用密码 | 在邮件账户里开启 IMAP 访问 |
| 其他自定义邮箱 | 密码或授权码 | 自动探测服务器，探测不到时手动填写 |

服务器地址、各家的特殊之处与资料来源见 [docs/providers.md](docs/providers.md)。

### Outlook：登记一次应用 ID

微软已停用密码登录，并要求每个邮件客户端使用自己登记的应用 ID。登记免费，只需要一次，之后所有 Outlook 邮箱共用：

1. 打开 [Microsoft Entra 的“应用注册”](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade)，点击“新注册”。
2. 账户类型选择“任何组织目录中的账户和个人 Microsoft 账户”。
3. 重定向 URI 的平台选择“公共客户端/本机”，填入 `http://localhost/oauth/callback`。微软对 localhost 忽略端口，照抄即可。
4. 注册完成后复制“应用程序(客户端) ID”，粘贴到添加 Outlook 邮箱的页面，或“设置 → 网络”。

不需要创建客户端密钥，也不需要提前添加 API 权限，登录时会逐项征得同意。组织账户若被管理员禁止自行同意，需要管理员批准。

### Gmail：能收信但不能发信

不少代理线路会拦截发信端口（465、587），表现为收信正常、寄信一直排队。有两个办法：

- **换线路**：在代理软件里让 `smtp.gmail.com` 走一条放行发信端口的节点，不需要改动这里的任何设置。
- **改走 Gmail 接口**：通过网页用的 443 端口寄信，能打开 Google 就能用。在“设置 → 账户 → 发信方式”点“改用 HTTPS 发信”，界面会带你完成下面几步。

Google 要求每个邮件客户端使用自己登记的应用。登记免费，每个 Gmail 账户一次：

1. 打开 [Google Cloud 的“个人模式”](https://console.cloud.google.com/auth/overview/personal)，用这个 Gmail 账户登录。
2. 应用类型选“桌面应用（Desktop app）”，勾选同意条款，点“继续（Continue）”。
3. 在弹出的窗口里下载 JSON 文件，导入到程序里。密钥只在这时显示一次。
4. 为同一个项目[启用 Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com)，回到程序点“使用 Google 授权”。

只申请“发送邮件”一项权限，收信仍然使用应用密码。个人模式的应用只有登记它的账户能授权，因此不必提交审核，授权也不会过期；连续六个月没有使用时，Google 会删除它，重新登记即可。

## 使用

### AI 总结与翻译

第一次点“总结”或“翻译”时会引导连接 AI 服务，也可以在“设置 → AI 助手”里管理。可选 DeepSeek、通义千问、Kimi、智谱、豆包、硅基流动、Claude、OpenAI、Gemini、OpenRouter，以及跑在本机的 Ollama 与 LM Studio；其他兼容 OpenAI 接口的服务选“其他服务”填写地址。

- **总结**（`M`）：先给一句结论，再列要点，需要你做的事和期限单独放在右侧。同一话题的往来会一起总结。
- **翻译**（`T`）：保留原来的排版、链接与图片，可以切换译文、对照、原文。默认译成简体中文，另有 13 种语言可选。
- **该用时会亮起来**：遇到外文邮件，“翻译”按钮自动高亮；信很长或往来很多时，高亮的是“总结”。
- **费用**：由你自己的 API Key 结算。结果会缓存，再次打开同一封邮件不会重复消耗。
- **隐私**：只有点了按钮才会发送。总结时发送同一往来（最多 20 封）的主题、日期、收发件人、附件名称与正文，你自己的地址会写成“Me”；翻译时只发送主题与正文文字。附件内容和图片都不发送。换用 Ollama 或 LM Studio 时，内容不会离开这台电脑。

### 搜索

直接输入关键词会搜索主题、往来的人和已缓存的正文；结果底部可以继续到服务器上搜。也支持条件：

| 写法 | 含义 |
| --- | --- |
| `from:苏晚`、`发件人:苏晚` | 发件人的名字或地址 |
| `to:许言`、`收件人:许言` | 收件人或抄送 |
| `subject:合同`、`主题:"季度 报告"` | 只搜主题，引号内的空格不拆分 |
| `is:unread`、`is:read`、`is:starred` | 未读、已读、星标，也可以写 `is:未读` |
| `has:attachment`、`has:附件` | 带附件 |

### 快捷键

| 按键 | 作用 | 按键 | 作用 |
| --- | --- | --- | --- |
| `J` / `K` | 下一封 / 上一封 | `C` | 写新邮件 |
| `/` | 搜索 | `R` / `A` / `F` | 回复 / 回复全部 / 转发 |
| `Ctrl K` | 命令面板 | `Ctrl Enter` | 寄出 |
| `M` | AI 总结 | `T` | AI 翻译 |
| `E` | 归档 | `S` / `U` | 星标 / 已读与未读 |
| `Delete` | 删除 | `X` / `Ctrl A` | 勾选当前 / 勾选全部 |

按住 `Shift` 点击可以勾选一段范围。

## 数据与安全

- **存放位置**：用户目录下的 `.volant-mail`，包含数据库、草稿附件、日志与窗口配置。删除这个目录就是彻底清空。
- **授权码与 API Key**：用 AES-256-GCM 加密后入库，主密钥单独存放在系统钥匙串（Windows 凭据管理器 / macOS 钥匙串 / Secret Service）。把数据目录拷到另一台电脑，它们无法解开，需要重新填写。
- **本机服务**：只监听 `127.0.0.1`，并校验 Host、Origin 与会话 Cookie，其他网页和局域网设备都无法访问。
- **邮件正文**：经过净化后放在独立的沙箱页面里显示，脚本不会执行；远程图片默认不加载，避免发件人知道你何时读了信。
- **链接**：文字写的是一个网址、实际指向另一个时会先提醒；显示名冒充其他地址时也会标出。
- **草稿**：只保存在本机，不会同步到服务器的草稿箱。
- **AI**：没有连接 AI 服务时不会有任何内容发出；连接后也只在你主动点击时才发送，[范围见上](#ai-总结与翻译)。

更完整的说明见 [docs/architecture.md](docs/architecture.md#安全设计)。

## 命令与配置

| 命令 | 作用 |
| --- | --- |
| `npm start` | 启动并打开窗口；重复运行只会再开一个窗口，不会启动第二份服务 |
| `npm run start:headless` | 只启动服务，在终端打印访问地址 |
| `npm run demo` | 离线体验 |
| `npm run build` | 构建界面 |
| `npm test` | 运行全部测试 |
| `npm run typecheck` | 类型检查 |
| `npm run probe:providers` | 逐个连接各家服务器，核对地址、端口与证书；只连接，不登录 |
| `npm run shortcut` | 在桌面创建快捷方式，可用 `-- --output=<目录>` 改变位置 |
| `npm run package` | 生成安装包与免安装版并自检；`-- --output=<目录>` 改变位置，`-- --offline` 不联网 |

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `VOLANT_DATA_DIR` | `~/.volant-mail` | 数据目录 |
| `VOLANT_PORT` | `27460` | 服务端口，被占用时自动改用空闲端口 |
| `VOLANT_KEY_STORAGE` | `system-keychain` | 设为 `local-file` 时主密钥存为数据目录里的文件 |
| `VOLANT_LOG_LEVEL` | `info` | 日志级别，日志位于数据目录的 `logs/volant.log` |
| `VOLANT_MICROSOFT_AUTHORITY` | `https://login.microsoftonline.com/common` | 微软登录入口，限定某个组织时可替换 |
| `VOLANT_MICROSOFT_GRAPH_SEND_URL` | `https://graph.microsoft.com/v1.0/me/sendMail` | 微软的发信接口，使用世纪互联等独立环境时可替换 |
| `VOLANT_WEB_DIST_DIR` | `apps/web/dist` | 界面文件的位置，由打包后的启动器设置，一般不需要改 |
| `VOLANT_INSTALL_DIR` | `%LOCALAPPDATA%` | 仅对免安装版有效：程序文件解到哪个目录之下 |

代理在“设置 → 网络”里填写（支持 HTTP 与 SOCKS），再到需要的账户或 AI 服务里单独打开“通过代理连接”。

## 开发

前后端分开启动，界面支持热更新：

```powershell
npm run dev:server
```

```powershell
npm run dev:web
```

然后把第一个终端打印的地址里的端口换成 `27461` 打开。

```text
apps/server          本机服务：收发引擎、同步、数据库、接口
apps/web             界面：Vue 3 + Pinia
packages/shared      前后端共用：接口契约、错误码、邮箱与 AI 服务目录、上限
tools/mail-sandbox   测试与体验用的模拟邮件服务器（IMAP + SMTP）
tools/ai-sandbox     测试与体验用的模拟 AI 服务
tools/demo           离线体验
tools/maintenance    服务器探测、快捷方式
tools/packaging      生成安装包与免安装版，并对成品自检
docs                 架构、接口、服务商说明
```

- [docs/architecture.md](docs/architecture.md)：分层、数据流、关键流程、表结构、安全设计
- [docs/api.md](docs/api.md)：接口、事件、错误码
- [docs/providers.md](docs/providers.md)：各家服务器、差异处理、如何新增服务商

## 已知限制

- 收发引擎用模拟服务器做过完整测试，也核对过各家真实服务器的地址、端口与证书；但没有用真实账户逐家登录过。遇到登录失败时，界面会显示服务器的原始回复，便于排查。
- AI 功能用模拟的服务做过完整测试，请求参数按各家官方文档核对；但没有用真实的 API Key 逐家调用过。连接时会先让模型实际回答一次，不可用会当场提示原因。
- 关闭窗口即退出，不会在后台常驻收信。
- 不支持 S/MIME、PGP、日历与联系人同步，也不支持 POP3。
- 在 Windows 11 上开发和测试；macOS 与 Linux 有对应实现，但尚未实测，安装包与免安装版也只有 Windows 版。

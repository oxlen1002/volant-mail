import { PRODUCT_NAME } from '../brand.ts';
import type {
  ProviderDefinition,
  ProviderId,
  ProviderTraits,
  ServerEndpoint,
  ServerProfile,
} from './provider-types.ts';

const tls = (host: string, port: number): ServerEndpoint => ({ host, port, security: 'tls' });
const startTls = (host: string, port: number): ServerEndpoint => ({ host, port, security: 'starttls' });

/** 多数服务商同时开放 465(TLS) 与 587(STARTTLS)，优先使用全程加密的 465 */
const smtpWithFallback = (host: string): ServerEndpoint[] => [tls(host, 465), startTls(host, 587)];
/** 网易没有开放 587，备用的加密端口是 994 */
const neteaseSmtp = (host: string): ServerEndpoint[] => [tls(host, 465), tls(host, 994)];

const STANDARD_TRAITS: ProviderTraits = {
  imapUsernameFormats: ['full-address'],
  requiresIdAfterLogin: false,
  pollCommand: 'NOOP',
  savesSentCopy: false,
};

const NETEASE_TRAITS: ProviderTraits = {
  ...STANDARD_TRAITS,
  requiresIdAfterLogin: true,
  // 163/126 未声明 IDLE，且 NOOP 不保证推送新邮件，重新 SELECT 最可靠
  pollCommand: 'SELECT',
};

function profile(
  id: string,
  label: string,
  servers: { imap: ServerEndpoint; smtp: ServerEndpoint[] },
  match: { domains?: string[]; mxSuffixes?: string[]; consoleUrl?: string } = {},
): ServerProfile {
  return {
    id,
    label,
    domains: match.domains ?? [],
    mxSuffixes: match.mxSuffixes ?? [],
    imap: servers.imap,
    smtp: servers.smtp,
    ...(match.consoleUrl ? { consoleUrl: match.consoleUrl } : {}),
  };
}

const NETEASE_GUIDE_URL =
  'https://help.mail.163.com/faqDetail.do?code=d7a5dc8471cd0c0e8b4b8f4f8e49998b374173cfe9171305fa1ce630d7f67ac2a5feb28b66796d3b';

const neteaseSteps = (webmailHost: string): string[] => [
  `登录 ${webmailHost} 网页版`,
  '进入“设置 → POP3/SMTP/IMAP”，开启 IMAP/SMTP 服务',
  '点击“新增授权密码”，按提示完成短信验证',
  '复制 16 位授权码粘贴到这里（只显示一次）',
];

/**
 * 服务商目录。主机、端口与证书均可用 `npm run probe:providers` 对真实服务器复核。
 * 新增服务商只需在此追加一项，前后端会同时生效。
 */
export const PROVIDER_CATALOG: readonly ProviderDefinition[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'personal',
    domainSummary: 'gmail.com · Google 账户',
    authMethod: 'password',
    credentialBadge: '16位应用密码',
    credentialLabel: '应用密码',
    credentialLength: 16,
    consoleLabel: '获取应用密码',
    consoleUrl: 'https://myaccount.google.com/apppasswords',
    guideUrl: 'https://support.google.com/accounts/answer/185833?hl=zh-Hans',
    credentialSteps: [
      '在 Google 账户的“安全性”中开启两步验证',
      `打开“应用专用密码”页面，新建一个名为“${PRODUCT_NAME}”的密码`,
      '复制 16 位密码粘贴到这里，空格会自动去除',
    ],
    notice: '中国大陆网络通常需要代理。有的代理节点只放行收信，接入后可以改用 HTTPS 发信。',
    serverProfiles: [
      profile(
        'default',
        'Google',
        { imap: tls('imap.gmail.com', 993), smtp: smtpWithFallback('smtp.gmail.com') },
        {
          domains: ['gmail.com', 'googlemail.com'],
          mxSuffixes: ['l.google.com', 'googlemail.com', 'smtp.google.com'],
        },
      ),
    ],
    webSendChannel: 'gmail-api',
    traits: { ...STANDARD_TRAITS, savesSentCopy: true },
  },
  {
    id: 'qq',
    name: 'QQ 邮箱',
    category: 'personal',
    domainSummary: 'qq.com / foxmail.com',
    authMethod: 'password',
    credentialBadge: '16位授权码',
    credentialLabel: '授权码',
    credentialLength: 16,
    consoleLabel: '获取授权码',
    consoleUrl: 'https://wx.mail.qq.com/',
    guideUrl: 'https://help.mail.qq.com/detail/0/1087',
    credentialSteps: [
      '登录 QQ 邮箱网页版，进入“设置 → 账号与安全”',
      '开启“POP3/IMAP/SMTP/Exchange/CardDAV 服务”',
      '用绑定手机发送验证短信，页面会显示 16 位授权码',
      '复制授权码粘贴到这里，不要填写 QQ 密码',
    ],
    notice: null,
    serverProfiles: [
      profile(
        'default',
        'QQ 邮箱',
        { imap: tls('imap.qq.com', 993), smtp: smtpWithFallback('smtp.qq.com') },
        { domains: ['qq.com', 'foxmail.com', 'vip.qq.com'] },
      ),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'netease-163',
    name: '网易 163 邮箱',
    category: 'personal',
    domainSummary: '163.com / yeah.net',
    authMethod: 'password',
    credentialBadge: '客户端授权码',
    credentialLabel: '授权码',
    credentialLength: 16,
    consoleLabel: '获取授权码',
    consoleUrl: 'https://mail.163.com/',
    guideUrl: NETEASE_GUIDE_URL,
    credentialSteps: neteaseSteps('mail.163.com'),
    notice: null,
    serverProfiles: [
      profile(
        'default',
        '163.com',
        { imap: tls('imap.163.com', 993), smtp: neteaseSmtp('smtp.163.com') },
        { domains: ['163.com'] },
      ),
      profile(
        'yeah',
        'yeah.net',
        { imap: tls('imap.yeah.net', 993), smtp: neteaseSmtp('smtp.yeah.net') },
        { domains: ['yeah.net'], consoleUrl: 'https://www.yeah.net/' },
      ),
      profile(
        'vip',
        'VIP 163',
        { imap: tls('imap.vip.163.com', 993), smtp: neteaseSmtp('smtp.vip.163.com') },
        { domains: ['vip.163.com'], consoleUrl: 'https://vip.163.com/' },
      ),
    ],
    webSendChannel: null,
    traits: NETEASE_TRAITS,
  },
  {
    id: 'netease-126',
    name: '网易 126 邮箱',
    category: 'personal',
    domainSummary: '126.com · 网易通行证',
    authMethod: 'password',
    credentialBadge: '客户端授权码',
    credentialLabel: '授权码',
    credentialLength: 16,
    consoleLabel: '获取授权码',
    consoleUrl: 'https://mail.126.com/',
    guideUrl: NETEASE_GUIDE_URL,
    credentialSteps: neteaseSteps('mail.126.com'),
    notice: null,
    serverProfiles: [
      profile(
        'default',
        '126.com',
        { imap: tls('imap.126.com', 993), smtp: neteaseSmtp('smtp.126.com') },
        { domains: ['126.com'] },
      ),
      profile(
        'vip',
        'VIP 126',
        { imap: tls('imap.vip.126.com', 993), smtp: neteaseSmtp('smtp.vip.126.com') },
        { domains: ['vip.126.com'], consoleUrl: 'https://vip.126.com/' },
      ),
    ],
    webSendChannel: null,
    traits: NETEASE_TRAITS,
  },
  {
    id: 'icloud',
    name: 'iCloud Mail',
    category: 'personal',
    domainSummary: 'icloud.com / me.com',
    authMethod: 'password',
    credentialBadge: 'App 专用密码',
    credentialLabel: 'App 专用密码',
    credentialLength: 19,
    consoleLabel: '获取专用密码',
    consoleUrl: 'https://account.apple.com/account/manage',
    guideUrl: 'https://support.apple.com/zh-cn/102654',
    credentialSteps: [
      '登录 account.apple.com，进入“登录和安全”',
      `点击“App 专用密码”，生成一个名为“${PRODUCT_NAME}”的密码`,
      '复制 xxxx-xxxx-xxxx-xxxx 格式的密码粘贴到这里',
    ],
    notice: '需要先为 Apple 账户开启双重认证。',
    serverProfiles: [
      profile(
        'default',
        'iCloud',
        { imap: tls('imap.mail.me.com', 993), smtp: [startTls('smtp.mail.me.com', 587)] },
        { domains: ['icloud.com', 'me.com', 'mac.com'], mxSuffixes: ['mail.icloud.com'] },
      ),
    ],
    webSendChannel: null,
    // Apple 要求 IMAP 优先使用 @ 之前的部分，SMTP 使用完整地址
    traits: { ...STANDARD_TRAITS, imapUsernameFormats: ['local-part', 'full-address'] },
  },
  {
    id: 'outlook',
    name: 'Outlook / Hotmail',
    category: 'personal',
    domainSummary: 'outlook.com / hotmail.com',
    authMethod: 'oauth2',
    credentialBadge: 'OAuth2 登录',
    credentialLabel: 'Microsoft 登录',
    credentialLength: null,
    consoleLabel: 'IMAP 开关设置',
    consoleUrl: 'https://outlook.live.com/mail/0/options/mail/forwarding',
    guideUrl: 'https://support.microsoft.com/zh-cn/outlook/pop-imap-and-smtp-settings-for-outlook-com',
    credentialSteps: [
      '首次使用时，按提示配置一次 Microsoft 应用 ID',
      '点击“使用 Microsoft 登录”，在浏览器中完成授权',
      '若提示未开启 IMAP，到网页版“设置 → 邮件 → 转发和 IMAP”打开开关',
    ],
    notice: '支持个人号与 Microsoft 365。微软已停用密码登录，只能使用 OAuth2。',
    serverProfiles: [
      profile(
        'personal',
        '个人邮箱',
        { imap: tls('outlook.office365.com', 993), smtp: [startTls('smtp-mail.outlook.com', 587)] },
        { domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'live.cn', 'outlook.jp', 'hotmail.co.uk'] },
      ),
      profile(
        'microsoft-365',
        'Microsoft 365',
        { imap: tls('outlook.office365.com', 993), smtp: [startTls('smtp.office365.com', 587)] },
        {
          domains: ['onmicrosoft.com'],
          mxSuffixes: ['mail.protection.outlook.com', 'mx.microsoft'],
          consoleUrl: 'https://outlook.office.com/mail/options/mail/forwarding',
        },
      ),
    ],
    webSendChannel: 'graph',
    traits: { ...STANDARD_TRAITS, savesSentCopy: true },
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    category: 'personal',
    domainSummary: 'fastmail.com · 极客隐私邮箱',
    authMethod: 'password',
    credentialBadge: 'App Password',
    credentialLabel: 'App Password',
    credentialLength: 16,
    consoleLabel: '获取应用密码',
    consoleUrl: 'https://app.fastmail.com/settings/security',
    guideUrl: 'https://www.fastmail.com/help/articles/360058752854/',
    credentialSteps: [
      '登录 Fastmail，进入“Settings → Privacy & Security”',
      '在“Connected apps & API tokens”中管理 App passwords',
      '新建密码，权限选择 Mail (IMAP/POP/SMTP)，复制后粘贴到这里',
    ],
    notice: 'Basic 套餐不含 IMAP/SMTP，需要升级后才能接入。',
    serverProfiles: [
      profile(
        'default',
        'Fastmail',
        { imap: tls('imap.fastmail.com', 993), smtp: smtpWithFallback('smtp.fastmail.com') },
        { domains: ['fastmail.com', 'fastmail.fm', 'fastmail.cn'], mxSuffixes: ['messagingengine.com'] },
      ),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'yahoo',
    name: 'Yahoo Mail',
    category: 'personal',
    domainSummary: 'yahoo.com · 雅虎邮箱',
    authMethod: 'password',
    credentialBadge: '应用密码',
    credentialLabel: '应用密码',
    credentialLength: 16,
    consoleLabel: '获取应用密码',
    consoleUrl: 'https://login.yahoo.com/account/security',
    guideUrl: 'https://help.yahoo.com/kb/SLN15241.html',
    credentialSteps: [
      '登录 Yahoo 的“Account Security”页面',
      '在“External connections”中点击 Create app password',
      '输入名称“Volant”并生成，复制一次性密码粘贴到这里',
    ],
    notice: null,
    serverProfiles: [
      profile(
        'default',
        'Yahoo',
        { imap: tls('imap.mail.yahoo.com', 993), smtp: smtpWithFallback('smtp.mail.yahoo.com') },
        {
          domains: ['yahoo.com', 'ymail.com', 'rocketmail.com', 'yahoo.com.hk', 'yahoo.com.tw', 'yahoo.co.uk'],
          mxSuffixes: ['yahoodns.net'],
        },
      ),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'yandex',
    name: 'Yandex Mail',
    category: 'personal',
    domainSummary: 'yandex.com / yandex.ru',
    authMethod: 'password',
    credentialBadge: '应用密码',
    credentialLabel: '应用密码',
    credentialLength: 16,
    consoleLabel: '获取应用密码',
    consoleUrl: 'https://id.yandex.com/security/app-passwords',
    guideUrl: 'https://yandex.com/support/id/en/authorization/app-passwords',
    credentialSteps: [
      '在 Yandex Mail 设置的“Email clients”中，勾选 IMAP 与 App passwords and OAuth tokens',
      '打开 Yandex ID 的“App passwords”，类型选择 Mail',
      '复制生成的密码粘贴到这里（只显示一次）',
    ],
    notice: null,
    serverProfiles: [
      profile(
        'default',
        'Yandex',
        { imap: tls('imap.yandex.com', 993), smtp: smtpWithFallback('smtp.yandex.com') },
        {
          domains: ['yandex.com', 'yandex.ru', 'ya.ru', 'yandex.by', 'yandex.kz'],
          mxSuffixes: ['mx.yandex.net', 'mx.yandex.ru'],
        },
      ),
    ],
    webSendChannel: null,
    traits: { ...STANDARD_TRAITS, imapUsernameFormats: ['full-address', 'local-part'] },
  },
  {
    id: 'tencent-exmail',
    name: '腾讯企业邮箱',
    category: 'business',
    domainSummary: 'exmail.qq.com · 微信企业邮',
    authMethod: 'password',
    credentialBadge: '客户端密码',
    credentialLabel: '客户端专用密码',
    credentialLength: 16,
    consoleLabel: '获取客户端密码',
    consoleUrl: 'https://exmail.qq.com/login',
    guideUrl: 'https://service.exmail.qq.com/cgi-bin/help?subtype=1&id=28&no=1000564',
    credentialSteps: [
      '登录企业邮箱网页版，进入“设置 → 邮箱绑定”',
      '绑定微信后开启“安全登录”',
      '在“客户端专用密码”处点击“生成新密码”，复制后粘贴到这里',
    ],
    notice: '未开启安全登录的账户，可以直接使用邮箱密码。',
    serverProfiles: [
      profile(
        'mainland',
        '国内线路',
        { imap: tls('imap.exmail.qq.com', 993), smtp: [tls('smtp.exmail.qq.com', 465)] },
        { mxSuffixes: ['mxbiz1.qq.com', 'mxbiz2.qq.com'] },
      ),
      profile('overseas', '海外线路', {
        imap: tls('hwimap.exmail.qq.com', 993),
        smtp: [tls('hwsmtp.exmail.qq.com', 465)],
      }),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'aliyun-qiye',
    name: '阿里企业邮箱',
    category: 'business',
    domainSummary: 'qiye.aliyun.com · 钉钉企业邮',
    authMethod: 'password',
    credentialBadge: '三方客户端密码',
    credentialLabel: '三方客户端安全密码',
    credentialLength: 16,
    consoleLabel: '获取安全密码',
    consoleUrl: 'https://qiye.aliyun.com/',
    guideUrl: 'https://help.aliyun.com/zh/document_detail/444269.html',
    credentialSteps: [
      '登录阿里邮箱网页版，点击“设置 → 查看更多设置”',
      '进入“账户与安全 → 账户安全”，打开“三方客户端安全密码”',
      '点击“生成新密码”，完成短信验证后复制 16 位密码',
    ],
    notice: '需要管理员先允许三方客户端登录，并为账号开启 IMAP/SMTP 协议。',
    serverProfiles: [
      profile(
        'mainland',
        '国内企业邮',
        { imap: tls('imap.qiye.aliyun.com', 993), smtp: smtpWithFallback('smtp.qiye.aliyun.com') },
        { mxSuffixes: ['qiye.aliyun.com', 'mxhichina.com'] },
      ),
      profile(
        'singapore',
        '新加坡企业邮',
        { imap: tls('imap.sg.aliyun.com', 993), smtp: [tls('smtp.sg.aliyun.com', 465)] },
        { mxSuffixes: ['sg.aliyun.com'] },
      ),
      profile(
        'personal',
        '阿里云个人邮箱',
        { imap: tls('imap.aliyun.com', 993), smtp: [tls('smtp.aliyun.com', 465)] },
        { domains: ['aliyun.com'], consoleUrl: 'https://mail.aliyun.com/' },
      ),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'feishu',
    name: '飞书企业邮箱',
    category: 'business',
    domainSummary: 'feishu.cn / larksuite.com',
    authMethod: 'password',
    credentialBadge: '三方客户端专用密码',
    credentialLabel: '第三方客户端专用密码',
    credentialLength: 16,
    consoleLabel: '打开管理后台',
    consoleUrl: 'https://www.feishu.cn/admin',
    guideUrl: 'https://www.feishu.cn/hc/zh-CN/articles/902478147400',
    credentialSteps: [
      '打开飞书桌面端，进入“设置 → 邮箱 → 第三方邮箱客户端登录”',
      '选择设备类型，生成专用密码',
      '复制专用密码粘贴到这里，不要填写飞书登录密码',
    ],
    notice: '看不到入口时，请管理员在“管理后台 → 邮箱 → 第三方邮箱客户端”中开启。',
    serverProfiles: [
      profile(
        'feishu',
        '飞书',
        { imap: tls('imap.feishu.cn', 993), smtp: smtpWithFallback('smtp.feishu.cn') },
        { mxSuffixes: ['feishu.cn'] },
      ),
      profile(
        'lark',
        'Lark 国际版',
        { imap: tls('imap.larksuite.com', 993), smtp: smtpWithFallback('smtp.larksuite.com') },
        { mxSuffixes: ['larksuite.com'] },
      ),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'zoho',
    name: 'Zoho Mail',
    category: 'business',
    domainSummary: 'zoho.com / zohomail.cn',
    authMethod: 'password',
    credentialBadge: '应用专用密码',
    credentialLabel: '应用专用密码',
    credentialLength: 12,
    consoleLabel: '获取应用密码',
    consoleUrl: 'https://accounts.zoho.com/home#security/app_password',
    guideUrl: 'https://www.zoho.com/accounts/help/appspecificpassword.html',
    credentialSteps: [
      '在 Zoho Mail“设置 → 邮件账户”中勾选 IMAP 访问',
      '打开 Zoho 账户的“安全 → 应用专用密码”，生成新密码',
      '复制 12 位密码粘贴到这里；未开启两步验证时可直接使用账户密码',
    ],
    notice: '自有域名的付费组织请选择“组织版”线路。',
    serverProfiles: [
      profile(
        'global',
        '国际个人版',
        { imap: tls('imap.zoho.com', 993), smtp: smtpWithFallback('smtp.zoho.com') },
        { domains: ['zoho.com', 'zohomail.com'] },
      ),
      profile(
        'global-organization',
        '国际组织版',
        { imap: tls('imappro.zoho.com', 993), smtp: smtpWithFallback('smtppro.zoho.com') },
        { mxSuffixes: ['zoho.com'] },
      ),
      profile(
        'china',
        '中国个人版',
        { imap: tls('imap.zoho.com.cn', 993), smtp: smtpWithFallback('smtp.zoho.com.cn') },
        { domains: ['zohomail.cn', 'zoho.com.cn'], consoleUrl: 'https://accounts.zoho.com.cn/home#security/app_password' },
      ),
      profile(
        'china-organization',
        '中国组织版',
        { imap: tls('imappro.zoho.com.cn', 993), smtp: smtpWithFallback('smtppro.zoho.com.cn') },
        { mxSuffixes: ['zoho.com.cn'], consoleUrl: 'https://accounts.zoho.com.cn/home#security/app_password' },
      ),
      profile(
        'europe',
        '欧洲组织版',
        { imap: tls('imappro.zoho.eu', 993), smtp: smtpWithFallback('smtppro.zoho.eu') },
        {
          domains: ['zohomail.eu', 'zoho.eu'],
          mxSuffixes: ['zoho.eu'],
          consoleUrl: 'https://accounts.zoho.eu/home#security/app_password',
        },
      ),
    ],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
  {
    id: 'custom',
    name: '其他自定义邮箱',
    category: 'business',
    domainSummary: '自建邮局 / 任意标准 IMAP',
    authMethod: 'password',
    credentialBadge: '标准协议',
    credentialLabel: '密码或授权码',
    credentialLength: null,
    consoleLabel: '',
    consoleUrl: null,
    guideUrl: null,
    credentialSteps: [
      '填写邮箱地址后，会自动探测服务器地址',
      '探测不到时，展开“服务器设置”手动填写 IMAP 与 SMTP',
      '公网服务器必须启用 TLS 或 STARTTLS',
    ],
    notice: null,
    serverProfiles: [],
    webSendChannel: null,
    traits: STANDARD_TRAITS,
  },
];

const PROVIDER_INDEX = new Map<ProviderId, ProviderDefinition>(
  PROVIDER_CATALOG.map((provider) => [provider.id, provider]),
);

export function getProvider(providerId: ProviderId): ProviderDefinition {
  const provider = PROVIDER_INDEX.get(providerId);
  if (!provider) {
    throw new Error(`未知的服务商：${providerId}`);
  }
  return provider;
}

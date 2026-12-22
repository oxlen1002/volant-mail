/** 收发策略常量。集中存放，便于按服务商反馈调优 */
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export const MAIL_POLICY = {
  sync: {
    /** 首次同步每个文件夹拉取的最近邮件数 */
    initialMessageCount: 200,
    /** 滚动到底时每次向服务器多取的数量 */
    olderMessageCount: 100,
    /** 邮件头分批抓取，每批入库后立即可见 */
    headerBatchSize: 50,
    /** 离线期间积压超过该数量时，只补最近一段并重置同步窗口 */
    maxCatchUpCount: 500,
    /** 摘要分批提取，先完成的先显示 */
    snippetBatchSize: 50,
    /** 后台预取正文的最近邮件数，保证常用邮件秒开且可离线阅读 */
    bodyPrefetchCount: 30,
    bodyPrefetchMaxBytes: 512 * 1024,
    /** 服务器推送之外的兜底轮询 */
    pollIntervalMs: 3 * MINUTE,
    changeDebounceMs: 400,
    /** 只为近期到达的邮件弹通知；把旧邮件移回收件箱不应惊动用户 */
    notifyWindowMs: 12 * HOUR,
    remoteSearchLimit: 50,
    /** 服务器曾经读不出的邮件，间隔多久再试一次 */
    unreadableRetryIntervalMs: 10 * MINUTE,
  },
  snippet: {
    plainTextBytes: 2 * 1024,
    /** HTML 邮件头部常有大段样式，需要多取一些才能碰到正文 */
    htmlBytes: 24 * 1024,
    maxLength: 160,
  },
  connection: {
    connectTimeoutMs: 20 * SECOND,
    greetingTimeoutMs: 15 * SECOND,
    socketTimeoutMs: 3 * MINUTE,
    /** 断开前与服务器道别的最长等待；连接可能早已被网络静默切断，不能因此拖住退出 */
    logoutTimeoutMs: 3 * SECOND,
    autoIdleDelayMs: 2 * SECOND,
    /** 定期重启 IDLE，及时发现被代理或 NAT 静默断开的连接 */
    idleRestartMs: 4 * MINUTE,
    pollRestartMs: 90 * SECOND,
    interactiveKeepAliveMs: 2 * MINUTE,
  },
  retry: {
    baseDelayMs: 3 * SECOND,
    maxDelayMs: 5 * MINUTE,
    maxOperationAttempts: 6,
    /** 断网期间，排队中的标记、移动等操作的重试间隔；恢复在线时会立即触发 */
    offlineOperationDelayMs: 30 * SECOND,
  },
  delivery: {
    smtpConnectTimeoutMs: 20 * SECOND,
    smtpSocketTimeoutMs: 2 * MINUTE,
    /** 走 HTTPS 接口发信时：连上对方的最长等待，以及整封信发出并得到答复的最长等待 */
    webConnectTimeoutMs: 20 * SECOND,
    webReplyTimeoutMs: 3 * MINUTE,
    /** 尚未连上服务器就失败的邮件可以放心重发；达到次数后转为“发送失败”由用户处理 */
    maxConnectAttempts: 5,
    connectRetry: { baseDelayMs: 15 * SECOND, maxDelayMs: 5 * MINUTE },
    /** 发信后等待服务器自动归档到“已发送”的检查间隔 */
    sentCopyCheckDelaysMs: [1.5 * SECOND, 3 * SECOND],
    sentCopyLookback: 15,
    shutdownFlushTimeoutMs: 20 * SECOND,
  },
  /** 归档、删除、移动的可撤销宽限期 */
  operationUndoMs: 6 * SECOND,
  attachment: {
    /** 超过该大小使用独立连接下载，避免阻塞正文读取 */
    dedicatedConnectionBytes: 1024 * 1024,
    /** 每次向服务器请求的分块；库的默认值 64KB 在高延迟线路上会非常慢 */
    chunkBytes: 512 * 1024,
    /** 大文件传到一半中断时，最多换几次连接续传 */
    maxResumeCount: 2,
    resumeDelayMs: 500,
  },
  oauth: {
    flowLifetimeMs: 10 * MINUTE,
    /** 访问令牌到期前提前刷新 */
    refreshLeadMs: 5 * MINUTE,
    connectTimeoutMs: 15 * SECOND,
    requestTimeoutMs: 20 * SECOND,
  },
  discovery: {
    dnsTimeoutMs: 4 * SECOND,
    probeTimeoutMs: 6 * SECOND,
  },
  cache: {
    maxStoredBodies: 3000,
  },
} as const;

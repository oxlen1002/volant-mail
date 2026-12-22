/** AI 请求的策略常量。集中存放，便于按各家服务的表现调优 */
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

export const AI_POLICY = {
  request: {
    connectTimeoutMs: 20 * SECOND,
    /** 两次收到数据之间的最长间隔。推理模型思考时也会持续推送，超过这个时间说明连接已经失效 */
    idleTimeoutMs: 75 * SECOND,
    /** 一次总结或整封翻译的总时长上限 */
    totalTimeoutMs: 8 * MINUTE,
    verifyTimeoutMs: 45 * SECOND,
    /** 只在还没有收到任何文字时重试，避免内容重复 */
    maxAttempts: 3,
    retry: { baseDelayMs: 900, maxDelayMs: 6 * SECOND },
  },
  /** 只是上限，按实际生成量计费；留有余量是因为推理模型的思考过程也算在内 */
  maxOutputTokens: { 'openai-compatible': 8_000, anthropic: 16_000 },
  verifyOutputTokens: 64,
  /** 单次能读的正文字数。本机模型默认的上下文很小，超出时会被悄悄截掉，因此主动控制 */
  maxInputLength: { cloud: 60_000, local: 6_000 },
  summary: {
    maxMessages: 20,
    /** 篇幅不够时，最新一封最多占用的比例，其余留给往来的前情 */
    newestMessageShare: 0.7,
  },
  translation: {
    /** 第一批尽量小，让第一段译文尽快出现 */
    firstBatchLength: 600,
    batchLength: 2_400,
    batchSegments: 40,
    concurrency: { cloud: 3, local: 1 },
  },
} as const;

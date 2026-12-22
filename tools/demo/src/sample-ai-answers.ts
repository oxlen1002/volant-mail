import { DAY, formatDay } from './sample-dates.ts';

interface SampleSummary {
  /** 去掉回复前缀后的主题开头；部分样例邮件的主题里带有日期 */
  subjectPrefix: string;
  lines: readonly string[];
}

/** 为样例邮件预先写好的总结，格式与真实模型的输出一致 */
export function createSampleSummaries(): SampleSummary[] {
  const today = formatDay(0);
  return [
    {
      subjectPrefix: 'Volant Mail 1.1 界面走查',
      lines: [
        '# 两处界面问题都已改好，陈默在等你决定周四评审由谁讲写信这一段',
        '- 邮戳换成偏青的浅色，对比度从 3.9 提高到 7 以上',
        '- 列表弧线在 125% 缩放下的一像素缝隙已修复，新稿已上传',
        '- 陈默可以准备材料，但更希望由你亲自来讲',
        `> 告诉陈默由谁来讲写信这一段 | ${today}下班前`,
      ],
    },
    {
      subjectPrefix: 'Speaking in Lisbon this spring',
      lines: [
        '# Marta 确认请你在周五做闭幕演讲，等你交一份简短的摘要',
        '- 时长 40 分钟，另有提问；会场约 300 人',
        '- 主题是你提出的邮戳：一枚公事公办的章如何成为信里最诚实的部分',
        '- 机票与酒店由主办方安排',
        `> 发送两段左右的演讲摘要 | ${formatDay(9 * DAY)}前`,
      ],
    },
    {
      subjectPrefix: '合同盖章件已寄出',
      lines: [
        '# 与“拾光书店”的合作合同已盖章，纸质件今天寄出',
        '- 扫描件、开票信息和品牌素材包都在附件里',
        '- 开票信息与去年一致',
        '> 交付首期设计稿 | 月底前',
      ],
    },
    {
      subjectPrefix: '邀请：1.1 设计评审',
      lines: ['# 唐梨邀请你参加 1.1 设计评审', `- 时间：${formatDay(2 * DAY)} 15:00，时长一小时`, '- 地点：二楼小会议室', '> 把日历邀请加进日程'],
    },
    {
      subjectPrefix: '年末调休与值班安排',
      lines: ['# 年末调休安排已定，各组需要提交值班名单', '- 调休期间办公室照常开放，门禁不变', '- 紧急联系人名单会在放假前公布', '> 提交本组值班名单 | 本周五前', '> 若远程值班，提前确认设备与网络'],
    },
    {
      subjectPrefix: '【紧急】您的工资补贴待领取',
      lines: [
        '# 一封自称财务部的邮件，催你点链接领取 1,860 元交通补贴',
        '! 发件地址是 secure-pay-center.example，并非公司域名；链接写着公司网址，实际指向另一个网站',
        '- 声称今日 24:00 失效，以此催促尽快操作',
        '- 领取前要求登录验证',
      ],
    },
    {
      subjectPrefix: '山里下雪了',
      lines: ['# 苏晚昨晚到了营地，今早山里下雪，写信与你分享', '- 准备明早四点出发，日出前爬到垭口看云海', '- 山里信号时有时无', '- 下周回城，想请你去老地方吃面'],
    },
    {
      subjectPrefix: '周末回来吃饭吗',
      lines: ['# 妈妈问你周末是否回家吃饭，爸爸新学了笋烧肉', '- 周六降温，路上多穿一点', '- 阳台的茉莉开了，给你留了两枝', '> 告诉妈妈哪天到，她去车站接你 | 出发前'],
    },
    {
      subjectPrefix: '本期电子账单已生成',
      lines: ['# 尾号 6027 的信用卡本期应还 ￥3,268.50', '- 最低还款 ￥326.85', '- 本期积分 3,268', `> 还款 ￥3,268.50 | ${formatDay(17 * DAY)}`],
    },
    {
      subjectPrefix: 'Issue 214',
      lines: ['# 本期周刊谈“经得起时间的界面”', '- 主角是一款 1998 年的记账软件，至今仍在更新', '- 作者解释了为什么拒绝重新设计它'],
    },
  ];
}

/** 样例外文邮件的逐段译文。编号标签代表原文里的加粗或链接，语序可以随译文调整 */
export const SAMPLE_TRANSLATIONS: ReadonlyMap<string, string> = new Map([
  ['Re: Speaking in Lisbon this spring', 'Re: 今年春天来里斯本演讲'],
  ['Speaking in Lisbon this spring', '今年春天来里斯本演讲'],
  ['Hello Lin,', '林舟，你好：'],
  [
    'I run a small type and interface conference in Lisbon. Your essay on quiet interfaces has been passed around our team for weeks, and we would love to have you on stage in April.',
    '我在里斯本办一个小型的字体与界面设计大会。你那篇谈“安静的界面”的文章，在我们团队里传阅了好几个星期，非常希望四月能请你上台讲讲。',
  ],
  ['Would you be open to it?', '你愿意来吗？'],
  ['Marta Figueiredo\nTypefest Lisbon', 'Marta Figueiredo\nTypefest 里斯本'],
  ['Hi Marta,', 'Marta，你好：'],
  [
    'I would be glad to join. I have been thinking about a talk on postmarks: how a small, bureaucratic stamp became the most honest part of a letter.',
    '很乐意参加。我一直想讲讲邮戳：一枚小小的、公事公办的章，怎么就成了一封信里最诚实的部分。',
  ],
  ['Lin', '林舟'],
  ['Lin Zhou wrote:', '林舟写道：'],
  ['Lin, this is wonderful news.', '林舟，这真是个好消息。'],
  [
    "We'd love to give you the closing slot on Friday. Forty minutes, plus questions. The room holds about three hundred, and the light at that hour comes straight through the west windows.",
    '我们想把周五的闭幕时段留给你：四十分钟，另加提问。会场大约能坐三百人，那个钟点，阳光正好从西边的窗户直直照进来。',
  ],
  [
    'Could you send a short abstract by the end of next week? Two paragraphs is plenty. We will take care of flights and the hotel.',
    '能否在下周末之前发来一份简短的摘要？两段就足够了。机票和酒店由我们安排。',
  ],
  ['Warmly,\nMarta', '祝好\nMarta'],
  ['Issue 214: Interfaces that age well', '第 214 期：经得起时间的界面'],
  ['OFFGRID WEEKLY', 'OFFGRID 周刊'],
  ['Interfaces that age well', '经得起时间的界面'],
  [
    'The software we keep returning to rarely looks new. It looks settled. This week: a ledger app from 1998 that still ships updates, and why its author refuses to redesign it.',
    '让我们一再回去用的软件，往往看起来并不新，而是很安稳。本周：一款 1998 年问世、至今仍在更新的记账软件，以及它的作者为什么拒绝重新设计。',
  ],
  ['Read the issue', '阅读本期'],
  ['[volant/volant-mail] Release v1.0.0', '[volant/volant-mail] 发布 v1.0.0'],
  ['<x1>v1.0.0</x1> was published by <x2>linzhou</x2>.', '<x2>linzhou</x2> 发布了 <x1>v1.0.0</x1>。'],
  ["What's new", '更新内容'],
  ['Fourteen providers, verified with a real sign-in before saving', '支持十四家服务商，保存前会真实登录一次加以验证'],
  ['Queued sending that survives a lost connection', '发信排队进行，断网也不会丢'],
  ['Remote images stay blocked until you ask', '远程图片默认不加载，由你决定'],
  ['You are receiving this because you are watching this repository.', '你收到这封邮件，是因为关注了这个仓库。'],
]);

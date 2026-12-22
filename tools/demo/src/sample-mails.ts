import type Mail from 'nodemailer/lib/mailer';
import { DEMO_ACCOUNTS, type DemoAccountKey, type DemoFolder } from './demo-accounts.ts';
import { drawLandscape, LANDSCAPE_PALETTES, type LandscapePalette } from './landscape-image.ts';
import { renderButton, renderFacts, renderLetter, renderPage, renderQuote, renderRow } from './mail-templates.ts';
import { DAY, formatDay, HOUR } from './sample-dates.ts';
import { createCalendarInvite, createPdf, createPlaceholderFile } from './sample-files.ts';

export interface SampleMail {
  account: DemoAccountKey;
  folder: DemoFolder;
  minutesAgo: number;
  isRead?: boolean;
  isStarred?: boolean;
  isAnswered?: boolean;
  mail: Mail.Options;
}

interface SampleOptions {
  /** 提供远程图片的本机地址，用来体验“图片默认不加载” */
  pictureBaseUrl: string;
}

const { personal, work, global, social } = DEMO_ACCOUNTS;
const personalAddress = `${personal.displayName} <${personal.email}>`;
const workAddress = `${work.displayName} <${work.email}>`;
const globalAddress = `${global.displayName} <${global.email}>`;
const socialAddress = `${social.displayName} <${social.email}>`;

const CHENMO = '陈默 <chenmo@yunshan.example>';
const XUYAN = '许言 <xuyan@yunshan.example>';
const TANGLI = '唐梨 <tangli@yunshan.example>';
const SUWAN = '苏晚 <suwan@lantern.example>';
const MARTA = 'Marta Figueiredo <marta@typefest.example>';

function picture(seed: number, palette: LandscapePalette, width = 1000, height = 640): Buffer {
  return drawLandscape({ width, height, seed, palette });
}

/** 围绕同一个主题来回讨论的一组邮件，用来检验对话聚合 */
function createDesignThread(): SampleMail[] {
  const subject = 'Volant Mail 1.1 界面走查';
  const [firstId, secondId, thirdId, fourthId] = ['walkthrough-1', 'walkthrough-2', 'walkthrough-3', 'walkthrough-4'].map((id) => `<${id}@yunshan.example>`);
  return [
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 2 * DAY + 3 * HOUR,
      isRead: true,
      isAnswered: true,
      mail: {
        from: CHENMO,
        to: workAddress,
        cc: [XUYAN, TANGLI],
        subject,
        messageId: firstId,
        html: renderLetter([
          '各位好，1.1 的界面稿整理完了，麻烦在周四评审前过一遍。',
          '重点看三处：信封头的邮戳在深色模式下够不够清楚；列表选中之后与信纸相连的那一段弧线；写信窗口里邮票切换账户的手感。',
          '走查清单在附件里，直接在表格里写意见就好。',
        ]),
        attachments: [
          { filename: '界面走查清单.xlsx', content: createPlaceholderFile(48) },
          { filename: 'Volant Mail 1.1 设计说明.pdf', content: createPdf('Volant Mail 1.1 Design Notes', ['1. Envelope header', '2. Message list', '3. Composer']) },
        ],
      },
    },
    {
      account: 'work',
      folder: 'sent',
      minutesAgo: 2 * DAY,
      isRead: true,
      mail: {
        from: workAddress,
        to: CHENMO,
        cc: [XUYAN, TANGLI],
        subject: `Re: ${subject}`,
        messageId: secondId,
        inReplyTo: firstId as string,
        references: firstId as string,
        html: renderLetter(['看完了，邮戳那版很喜欢。', '有一个问题：深色模式下油墨色偏灰，建议换成偏青的浅色，像夜里路灯照着的信。']),
      },
    },
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 1 * DAY + 5 * HOUR,
      isRead: true,
      mail: {
        from: XUYAN,
        to: [workAddress, CHENMO],
        subject: `Re: ${subject}`,
        messageId: thirdId,
        inReplyTo: secondId as string,
        references: [firstId as string, secondId as string],
        html: renderLetter(['同意换成偏青的。我顺手量了对比度，现在是 3.9，换完能到 7 以上。', '另外列表的弧线在 125% 缩放下有一像素的缝，截图给你们。']),
        attachments: [{ filename: '125%缩放截图.png', content: picture(21, LANDSCAPE_PALETTES.night, 900, 560) }],
      },
    },
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 26,
      isStarred: true,
      mail: {
        from: CHENMO,
        to: workAddress,
        cc: [XUYAN, TANGLI],
        subject: `Re: ${subject}`,
        messageId: fourthId,
        inReplyTo: thirdId as string,
        references: [firstId as string, secondId as string, thirdId as string],
        html:
          renderLetter([
            '两个问题都改好了，新稿已经传上去。',
            '还差最后一件事：<b>周四评审由谁来讲写信这一段？</b>我可以准备材料，但更想听你亲自讲讲“寄出时盖戳”的来历。',
            '方便的话今天下班前回我一句，我好排议程。',
          ]) + renderQuote('许言写道：', '<p>同意换成偏青的。我顺手量了对比度，现在是 3.9，换完能到 7 以上。</p>'),
      },
    },
  ];
}

function createPersonalMails(): SampleMail[] {
  return [
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 8,
      mail: {
        from: SUWAN,
        to: personalAddress,
        subject: '山里下雪了',
        messageId: '<snow-1@lantern.example>',
        html: `${renderLetter([
          '林舟，见字如面。',
          '昨晚到的营地，今早推开门，整座山都白了。信号时有时无，想着写封信给你，比发消息慢一点，也好一点。',
        ])}<p><img src="cid:morning@lantern.example" alt="清晨的山" width="560" style="max-width:100%;border-radius:6px;"></p>${renderLetter([
          '向导说这个时节能看到云海，要在日出前爬到垭口。我们准备明早四点出发，你要是在就好了，你总是最会挑看日出的位置。',
          '下周回城，老地方吃面？我请。',
          '苏晚',
        ])}`,
        attachments: [
          { filename: '清晨的山.png', content: picture(7, LANDSCAPE_PALETTES.dawn), cid: 'morning@lantern.example' },
          { filename: '垭口.png', content: picture(12, LANDSCAPE_PALETTES.dusk) },
          { filename: '营地路线.pdf', content: createPdf('Route to the pass', ['04:00  Leave the camp', '05:40  Reach the ridge', '06:55  Sunrise']) },
        ],
      },
    },
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 3 * HOUR + 12,
      isStarred: true,
      isRead: true,
      mail: {
        from: '妈妈 <chunhua@home.example>',
        to: personalAddress,
        subject: '周末回来吃饭吗',
        text: '舟舟：\n\n你爸新学了一道笋烧肉，说一定要等你回来才肯做。\n\n阳台上那盆茉莉又开了，给你留了两枝。天气预报说周六降温，路上多穿一点。\n\n回来提前说一声，我去车站接你。\n\n妈妈',
      },
    },
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 41,
      mail: {
        from: '青禾账号 <no-reply@account.qinghe.example>',
        to: personalAddress,
        subject: '你的登录验证码是 482 916',
        html: renderPage(
          [
            renderRow('<div style="font-size:17px;font-weight:700;color:#1d7a4f;">青禾账号</div>', 'padding:30px 36px 10px;'),
            renderRow('<p style="margin:0;color:#3a4148;font-size:15px;line-height:1.7;">你正在一台新设备上登录，请输入下面的验证码。</p>', 'padding:6px 36px 18px;'),
            renderRow('<div style="padding:18px 0;border-radius:8px;background:#f1f8f4;color:#14532d;font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;">482 916</div>'),
            renderRow('<p style="margin:0;color:#8a9199;font-size:13px;line-height:1.7;">验证码 10 分钟内有效。如果不是你本人操作，请忽略这封邮件，并尽快修改密码。</p>', 'padding:0 36px 32px;'),
          ].join(''),
        ),
      },
    },
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 5 * HOUR,
      isRead: true,
      mail: {
        from: '城际铁路 <ticket@rail.example>',
        to: personalAddress,
        subject: `购票成功：上海虹桥 → 苏州，${formatDay(4 * DAY)}`,
        html: renderPage(
          [
            renderRow('<div style="color:#ffffff;font-size:15px;">城际铁路 · 电子客票</div>', 'padding:18px 36px;background:#1c4f91;'),
            renderRow(
              `<table role="presentation" width="100%"><tr><td style="font-size:26px;font-weight:700;color:#1f2328;">上海虹桥<div style="margin-top:4px;color:#7a8088;font-size:14px;font-weight:400;">08:12</div></td><td align="center" style="color:#1c4f91;font-size:14px;">G7384<div style="margin-top:6px;border-top:2px solid #1c4f91;"></div><div style="margin-top:6px;color:#7a8088;">26 分钟</div></td><td align="right" style="font-size:26px;font-weight:700;color:#1f2328;">苏州<div style="margin-top:4px;color:#7a8088;font-size:14px;font-weight:400;">08:38</div></td></tr></table>`,
              'padding:30px 36px 20px;',
            ),
            renderRow(renderFacts([['乘车日期', formatDay(4 * DAY)], ['座位', '二等座 07 车 12F'], ['票价', '￥41.00'], ['订单号', 'E726 3390 18']])),
            renderRow('<p style="margin:0;color:#8a9199;font-size:13px;line-height:1.7;">请携带购票时使用的有效证件，提前 30 分钟到站。改签与退票可在开车前办理。</p>', 'padding:0 36px 30px;'),
          ].join(''),
          { background: '#e9eff6' },
        ),
      },
    },
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 9 * HOUR,
      mail: {
        from: '菜鸟驿站 <parcel@station.example>',
        to: personalAddress,
        subject: '包裹已到驿站，取件码 7-2-3018',
        text: '【青桐苑驿站】您有一件包裹已到站。\n\n取件码：7-2-3018\n地址：青桐苑北门驿站（营业至 21:30）\n承运：山鹰快运 SY20983317745\n\n请在 3 天内领取，逾期将退回发件人。',
      },
    },
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 1 * DAY + 2 * HOUR,
      isRead: true,
      mail: {
        from: '云海银行信用卡 <ebill@yunhaibank.example>',
        to: personalAddress,
        subject: '本期电子账单已生成',
        html: renderPage(
          [
            renderRow('<div style="font-size:19px;font-weight:700;color:#8c1d2f;">云海银行</div>', 'padding:28px 36px 6px;'),
            renderRow('<p style="margin:0;color:#3a4148;font-size:15px;line-height:1.8;">尊敬的林舟：<br>尾号 6027 的信用卡账单已生成，请在到期日前还款。</p>', 'padding:8px 36px 20px;'),
            renderRow('<div style="color:#7a8088;font-size:14px;">本期应还</div><div style="margin-top:2px;color:#1f2328;font-size:34px;font-weight:700;">￥3,268.50</div>'),
            renderRow(renderFacts([['最低还款', '￥326.85'], ['到期还款日', formatDay(17 * DAY)], ['本期积分', '3,268']])),
            renderRow(renderButton('查看账单明细', 'https://yunhaibank.example/bill', '#8c1d2f'), 'padding:0 36px 34px;'),
          ].join(''),
          { background: '#f6f1f1' },
        ),
      },
    },
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 2 * DAY + 6 * HOUR,
      isRead: true,
      mail: {
        from: '青桐苑物业服务中心 <service@qingtong.example>',
        to: personalAddress,
        subject: `关于${formatDay(3 * DAY)}停水检修的通知`,
        text: `尊敬的业主：\n\n因供水管道检修，${formatDay(3 * DAY)} 9:00 至 17:00 将暂停供水，影响范围为 3 至 8 号楼。请提前储水，并在离家前关好水龙头。\n\n如有疑问请致电物业前台。给您带来不便，敬请谅解。\n\n青桐苑物业服务中心`,
        attachments: [{ filename: '停水检修通知.pdf', content: createPdf('Maintenance notice', ['Water supply will be suspended', 'from 09:00 to 17:00.']) }],
      },
    },
  ];
}

function createNewsletters(pictureBaseUrl: string): SampleMail[] {
  const book = (title: string, author: string, note: string): string =>
    `<h3 style="margin:0 0 4px;color:#3b2f24;font-size:18px;">${title}</h3><div style="color:#a08c74;font-size:13px;">${author}</div><p style="margin:8px 0 0;color:#5b4d40;font-size:15px;line-height:1.85;">${note}</p>`;
  return [
    {
      account: 'personal',
      folder: 'inbox',
      minutesAgo: 6 * HOUR + 30,
      mail: {
        from: '拾光书店 <letter@shiguang.example>',
        to: personalAddress,
        subject: '本周书单：适合在火车上慢慢读的三本书',
        headers: { 'List-Unsubscribe': '<https://shiguang.example/unsubscribe>', 'List-Id': 'weekly.shiguang.example' },
        html: renderPage(
          [
            renderRow('<div style="color:#8a6a43;font-size:14px;letter-spacing:4px;">拾光书店</div><h1 style="margin:10px 0 0;color:#3b2f24;font-size:27px;line-height:1.4;">适合在火车上慢慢读的三本书</h1>', 'padding:34px 36px 22px;'),
            renderRow(`<img src="${pictureBaseUrl}/autumn.png" width="528" alt="秋天的山谷" style="display:block;width:100%;border-radius:6px;">`),
            renderRow(book('《山中来信》', '周野渡', '十二封没有寄出的信，写给十二个再也遇不到的人。读到第七封时，请抬头看看窗外。')),
            renderRow(book('《小城食单》', '沈知味', '从一碗面写到一座城。作者说，记住味道的人，不会真正离开。')),
            renderRow(book('《慢船》', '顾长川', '一条船顺江而下三十天。没有什么情节，却让人舍不得读完。')),
            renderRow(renderButton('到店里翻一翻', 'https://shiguang.example/weekly', '#8a6a43'), 'padding:4px 36px 30px;'),
            renderRow(`<p style="margin:0;color:#b3a28d;font-size:12px;line-height:1.7;">你收到这封信，是因为订阅了拾光书单。<a href="https://shiguang.example/unsubscribe" style="color:#8a6a43;">退订</a></p><img src="${pictureBaseUrl}/open.png?reader=linzhou" width="1" height="1" alt="">`, 'padding:0 36px 30px;'),
          ].join(''),
          { background: '#f4eee4', cardColor: '#fffdf8' },
        ),
      },
    },
    {
      account: 'global',
      folder: 'inbox',
      minutesAgo: 1 * DAY + 8 * HOUR,
      isRead: true,
      mail: {
        from: 'Offgrid Weekly <hello@offgrid.example>',
        to: globalAddress,
        subject: 'Issue 214: Interfaces that age well',
        headers: { 'List-Unsubscribe': '<https://offgrid.example/unsubscribe>' },
        html: renderPage(
          [
            renderRow('<div style="color:#f2c14e;font-size:14px;font-weight:700;">OFFGRID WEEKLY</div><h1 style="margin:12px 0 0;color:#ffffff;font-size:30px;line-height:1.25;">Interfaces that age well</h1>', 'padding:38px 36px 18px;'),
            renderRow('<p style="margin:0;color:#c5cad3;font-size:16px;line-height:1.75;">The software we keep returning to rarely looks new. It looks settled. This week: a ledger app from 1998 that still ships updates, and why its author refuses to redesign it.</p>'),
            renderRow(`<img src="${pictureBaseUrl}/night.png" width="528" alt="Night valley" style="display:block;width:100%;border-radius:6px;">`),
            renderRow(renderButton('Read the issue', 'https://offgrid.example/214', '#3a66d6'), 'padding:0 36px 38px;'),
          ].join(''),
          { background: '#0e1116', cardColor: '#171b22' },
        ),
      },
    },
    {
      account: 'personal',
      folder: 'newsletters',
      minutesAgo: 4 * DAY,
      isRead: true,
      mail: {
        from: '晨间播报 <daily@morning.example>',
        to: personalAddress,
        subject: '三分钟知道今天发生了什么',
        text: '早上好。\n\n1. 全国大部地区继续降温，出门记得添衣。\n2. 新一批古籍数字化成果上线，可以免费在线翻阅。\n3. 本地地铁 12 号线延长运营一小时。\n\n祝你今天顺利。',
      },
    },
  ];
}

function createWorkMails(): SampleMail[] {
  const reviewStart = new Date(Date.now() + 2 * DAY * 60_000);
  reviewStart.setHours(15, 0, 0, 0);
  return [
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 2 * HOUR + 5,
      mail: {
        from: XUYAN,
        to: workAddress,
        subject: '合同盖章件已寄出，附扫描件',
        html: renderLetter(['林舟，和“拾光书店”的合作合同盖好章了，纸质件今天寄出，扫描件先发你留底。', '开票信息和去年一样。对方希望月底前收到首期设计稿，时间上有问题随时说。']),
        attachments: [
          { filename: '合作合同（盖章扫描件）.pdf', content: createPdf('Cooperation Agreement', ['Signed copy for your records.']) },
          { filename: '开票信息.docx', content: createPlaceholderFile(22) },
          { filename: '品牌素材包.zip', content: createPlaceholderFile(1340) },
        ],
      },
    },
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 4 * HOUR + 40,
      mail: {
        from: TANGLI,
        to: workAddress,
        subject: '邀请：1.1 设计评审',
        text: '林舟你好，\n\n评审定在后天下午三点，二楼小会议室。日历邀请在附件里，打开就能加进日程。\n\n唐梨',
        icalEvent: { filename: '设计评审.ics', method: 'REQUEST', content: createCalendarInvite({ title: 'Volant Mail 1.1 设计评审', startsAt: reviewStart, durationMinutes: 60, location: '二楼小会议室' }) },
      },
    },
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 7 * HOUR + 15,
      isRead: true,
      mail: {
        from: '云杉监控 <alert@monitor.yunshan.example>',
        to: workAddress,
        subject: '[已恢复] 静态资源站响应时间超过 800 ms',
        html: `<div style="font-family:Consolas,Menlo,monospace;font-size:13px;line-height:1.7;color:#24292f;"><p style="margin:0 0 10px;"><span style="padding:2px 8px;border-radius:4px;background:#dafbe1;color:#116329;">已恢复</span> 静态资源站 / 华东一区</p><table cellpadding="6" style="border-collapse:collapse;border:1px solid #d0d7de;"><tr style="background:#f6f8fa;"><th align="left">指标</th><th align="right">告警时</th><th align="right">当前</th></tr><tr><td style="border-top:1px solid #d0d7de;">P95 响应</td><td align="right" style="border-top:1px solid #d0d7de;color:#cf222e;">1,204 ms</td><td align="right" style="border-top:1px solid #d0d7de;">186 ms</td></tr><tr><td style="border-top:1px solid #d0d7de;">错误率</td><td align="right" style="border-top:1px solid #d0d7de;">0.42%</td><td align="right" style="border-top:1px solid #d0d7de;">0.01%</td></tr></table><p style="margin:12px 0 0;color:#57606a;">持续 11 分钟，由缓存节点自动扩容后恢复。</p></div>`,
      },
    },
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 1 * DAY + 1 * HOUR,
      isRead: true,
      mail: {
        from: '人事行政 <hr@yunshan.example>',
        to: '全体同事 <all@yunshan.example>',
        subject: '年末调休与值班安排',
        html: renderLetter(['各位同事：', '年末调休安排已经确定，请各组在本周五前提交值班名单。', '<ul style="margin:0;padding-left:22px;"><li>调休期间办公室照常开放，门禁不变</li><li>远程值班同事请提前确认设备与网络</li><li>紧急联系人名单将在放假前统一公布</li></ul>', '提前祝大家假期愉快。']),
      },
    },
    {
      account: 'work',
      folder: 'inbox',
      minutesAgo: 58,
      mail: {
        // 显示名称冒充公司财务，真实地址却是陌生域名
        from: '"云杉设计财务部 finance@yunshan.example" <notice@secure-pay-center.example>',
        to: workAddress,
        subject: '【紧急】您的工资补贴待领取，今日失效',
        html: renderLetter([
          '您好，您本季度的交通补贴 1,860 元尚未领取，将于今日 24:00 失效。',
          '请点击链接登录验证后领取：<a href="https://secure-pay-center.example/login" style="color:#1a56db;">https://yunshan.example/finance/subsidy</a>',
          '财务部',
        ]),
      },
    },
  ];
}

function createGlobalMails(): SampleMail[] {
  return [
    {
      account: 'global',
      folder: 'inbox',
      minutesAgo: 1 * HOUR + 20,
      mail: {
        from: MARTA,
        to: globalAddress,
        subject: 'Re: Speaking in Lisbon this spring',
        messageId: '<lisbon-3@typefest.example>',
        inReplyTo: '<lisbon-2@gmail.example>',
        references: ['<lisbon-1@typefest.example>', '<lisbon-2@gmail.example>'],
        html:
          renderLetter([
            'Lin, this is wonderful news.',
            "We'd love to give you the closing slot on Friday. Forty minutes, plus questions. The room holds about three hundred, and the light at that hour comes straight through the west windows.",
            'Could you send a short abstract by the end of next week? Two paragraphs is plenty. We will take care of flights and the hotel.',
            'Warmly,<br>Marta',
          ]) + renderQuote('Lin Zhou wrote:', '<p>I would be glad to join. I have been thinking about a talk on postmarks: how a small, bureaucratic stamp became the most honest part of a letter.</p>'),
      },
    },
    {
      account: 'global',
      folder: 'sent',
      minutesAgo: 22 * HOUR,
      isRead: true,
      mail: {
        from: globalAddress,
        to: MARTA,
        subject: 'Re: Speaking in Lisbon this spring',
        messageId: '<lisbon-2@gmail.example>',
        inReplyTo: '<lisbon-1@typefest.example>',
        references: '<lisbon-1@typefest.example>',
        html: renderLetter(['Hi Marta,', 'I would be glad to join. I have been thinking about a talk on postmarks: how a small, bureaucratic stamp became the most honest part of a letter.', 'Lin']),
      },
    },
    {
      account: 'global',
      folder: 'inbox',
      minutesAgo: 1 * DAY + 20 * HOUR,
      isRead: true,
      isAnswered: true,
      mail: {
        from: MARTA,
        to: globalAddress,
        subject: 'Speaking in Lisbon this spring',
        messageId: '<lisbon-1@typefest.example>',
        html: renderLetter(['Hello Lin,', 'I run a small type and interface conference in Lisbon. Your essay on quiet interfaces has been passed around our team for weeks, and we would love to have you on stage in April.', 'Would you be open to it?', 'Marta Figueiredo<br>Typefest Lisbon']),
      },
    },
    {
      account: 'global',
      folder: 'inbox',
      minutesAgo: 10 * HOUR,
      isRead: true,
      mail: {
        from: 'Codehost <notifications@codehost.example>',
        to: globalAddress,
        subject: '[volant/volant-mail] Release v1.0.0',
        html: `<div style="font-family:-apple-system,'Segoe UI',sans-serif;font-size:14px;line-height:1.6;color:#1f2328;"><p><strong>v1.0.0</strong> was published by <strong>linzhou</strong>.</p><h3 style="margin:18px 0 8px;font-size:16px;">What's new</h3><ul style="padding-left:20px;"><li>Fourteen providers, verified with a real sign-in before saving</li><li>Queued sending that survives a lost connection</li><li>Remote images stay blocked until you ask</li></ul><pre style="padding:12px 14px;border-radius:6px;background:#f6f8fa;overflow:auto;"><code>npm install
npm run build
npm start</code></pre><p style="color:#59636e;font-size:12px;">You are receiving this because you are watching this repository.</p></div>`,
      },
    },
    {
      account: 'global',
      folder: 'drafts',
      minutesAgo: 3 * HOUR,
      isRead: true,
      mail: {
        from: globalAddress,
        to: MARTA,
        subject: 'Abstract: The honest part of a letter',
        html: renderLetter(['Postmarks were never meant to be beautiful. They cancel a stamp, record a place, and move on.', 'This talk is about ']),
      },
    },
  ];
}

function createSocialMails(): SampleMail[] {
  return [
    {
      account: 'social',
      folder: 'inbox',
      minutesAgo: 13 * HOUR,
      mail: {
        from: '顾北 <gubei@qq.example>',
        to: socialAddress,
        subject: '翻到了毕业旅行的照片',
        html: renderLetter(['舟舟！硬盘里翻出来的，十年了，那天的晚霞居然是真的不是滤镜。', '挑了几张发你，剩下的见面拷给你。对了，群里在约下个月聚会，就差你点头。']),
        attachments: [
          { filename: '湖边的晚霞.png', content: picture(33, LANDSCAPE_PALETTES.dusk) },
          { filename: '山顶.png', content: picture(45, LANDSCAPE_PALETTES.autumn) },
          { filename: '夜里的营地.png', content: picture(52, LANDSCAPE_PALETTES.night) },
        ],
      },
    },
    {
      account: 'social',
      folder: 'inbox',
      minutesAgo: 1 * DAY + 11 * HOUR,
      isRead: true,
      mail: {
        from: '松间民宿 <stay@songjian.example>',
        to: socialAddress,
        subject: `订房确认：${formatDay(12 * DAY)}入住，两晚`,
        html: renderPage(
          [
            renderRow('<h1 style="margin:0;color:#23402f;font-size:22px;">松间民宿</h1><p style="margin:8px 0 0;color:#55645a;font-size:15px;line-height:1.8;">房间留好了，壁炉也添了新柴。山路晚上不好走，尽量在天黑前到。</p>', 'padding:32px 36px 18px;'),
            renderRow(renderFacts([['房型', '听雪 · 大床房'], ['入住', `${formatDay(12 * DAY)} 14:00 后`], ['离店', `${formatDay(14 * DAY)} 12:00 前`], ['费用', '￥1,160，到店付款']]), 'padding:0 36px 34px;'),
          ].join(''),
          { background: '#e8eee9' },
        ),
      },
    },
    {
      account: 'social',
      folder: 'inbox',
      minutesAgo: 3 * DAY,
      isRead: true,
      mail: {
        from: '顾北 <gubei@qq.example>',
        to: [socialAddress, '方砚 <fangyan@qq.example>', '秦书 <qinshu@qq.example>', '夏里 <xiali@qq.example>'],
        subject: '聚会投票：火锅还是烧烤',
        text: '规矩照旧：迟到的人买单。\n\n火锅 2 票，烧烤 1 票，还有两个人没投。周日晚上截止。',
      },
    },
    {
      account: 'social',
      folder: 'junk',
      minutesAgo: 8 * HOUR,
      mail: {
        from: '幸运用户中心 <win@lucky-draw.example>',
        to: socialAddress,
        subject: '恭喜您获得最新款手机一部！！！',
        html: `<div style="text-align:center;font-family:sans-serif;"><h1 style="color:#d6001c;">恭喜中奖</h1><p>点击下方按钮立即领取，仅限今日。</p><p><a href="https://lucky-draw.example/claim" style="display:inline-block;padding:14px 40px;background:#d6001c;color:#fff;font-weight:bold;">立即领取</a></p></div>`,
      },
    },
  ];
}

const ARCHIVE_TOPICS: ReadonlyArray<readonly [from: string, subject: string, text: string]> = [
  [CHENMO, '周报：设计组第 %d 周', '本周完成了图标整理与组件命名，下周开始做写信窗口。附上工时统计。'],
  [XUYAN, '例会纪要 #%d', '结论：先做收信与阅读，发信第二阶段。待办已同步到看板。'],
  ['行政服务 <office@yunshan.example>', '会议室预订成功 #%d', '二楼小会议室已为你预留，使用后请关闭投影。'],
  [TANGLI, '用户访谈记录 %d', '受访者每天处理约六十封邮件，最在意的是“别漏掉重要的”。'],
  ['云杉监控 <alert@monitor.yunshan.example>', '[已恢复] 巡检报告 %d', '所有服务运行正常，无需处理。'],
];
const ARCHIVE_COUNT = 120;

/** 归档里放一批旧邮件，用来体验长列表的滚动与搜索 */
function createArchive(): SampleMail[] {
  return Array.from({ length: ARCHIVE_COUNT }, (_, index) => {
    const [from, subject, text] = ARCHIVE_TOPICS[index % ARCHIVE_TOPICS.length] ?? ARCHIVE_TOPICS[0]!;
    return {
      account: 'work',
      folder: 'archive',
      minutesAgo: 7 * DAY + index * 19 * HOUR + (index % 7) * 41,
      isRead: true,
      isStarred: index % 23 === 4,
      mail: { from, to: workAddress, subject: subject.replace('%d', String(ARCHIVE_COUNT - index)), text: `林舟你好，\n\n${text}\n` },
    } satisfies SampleMail;
  });
}

export function createSampleMails({ pictureBaseUrl }: SampleOptions): SampleMail[] {
  return [
    ...createDesignThread(),
    ...createPersonalMails(),
    ...createNewsletters(pictureBaseUrl),
    ...createWorkMails(),
    ...createGlobalMails(),
    ...createSocialMails(),
    ...createArchive(),
  ];
}

/** 启动一会儿之后才寄到的信，用来体验新邮件推送 */
export function createLateArrival(): SampleMail {
  return {
    account: 'personal',
    folder: 'inbox',
    minutesAgo: 0,
    mail: {
      from: SUWAN,
      to: personalAddress,
      subject: 'Re: 山里下雪了',
      inReplyTo: '<snow-1@lantern.example>',
      references: '<snow-1@lantern.example>',
      html: renderLetter(['刚才忘了说，垭口那张照片里左边第三座山，像不像你画过的那座？', '信号又要没了，先写到这里。']),
    },
  };
}

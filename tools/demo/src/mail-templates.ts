/** 样例邮件的版式。刻意采用真实商业邮件的写法：表格布局、内联样式、固定宽度，用来检验阅读效果 */

const FONT_STACK = "-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif";

interface PageOptions {
  background?: string;
  cardColor?: string;
  width?: number;
}

export function renderPage(content: string, { background = '#f3f4f6', cardColor = '#ffffff', width = 600 }: PageOptions = {}): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>a{text-decoration:none}@media(max-width:480px){.card{width:100%!important}}</style></head>
<body style="margin:0;padding:0;background:${background};font-family:${FONT_STACK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${background}"><tr><td align="center" style="padding:28px 12px;">
<table class="card" role="presentation" width="${width}" cellpadding="0" cellspacing="0" style="width:${width}px;max-width:100%;background:${cardColor};border-radius:10px;overflow:hidden;">${content}</table>
</td></tr></table></body></html>`;
}

export function renderRow(content: string, style = 'padding:0 36px 24px;'): string {
  return `<tr><td style="${style}">${content}</td></tr>`;
}

export function renderButton(label: string, url: string, color: string): string {
  return `<a href="${url}" style="display:inline-block;padding:11px 26px;border-radius:7px;background:${color};color:#ffffff;font-size:15px;font-weight:600;">${label}</a>`;
}

/** 两列的明细表，常见于账单与订单 */
export function renderFacts(facts: ReadonlyArray<readonly [label: string, value: string]>): string {
  const rows = facts.map(
    ([label, value]) =>
      `<tr><td style="padding:9px 0;color:#7a8088;font-size:14px;border-bottom:1px solid #eef0f2;">${label}</td><td align="right" style="padding:9px 0;color:#1f2328;font-size:14px;border-bottom:1px solid #eef0f2;">${value}</td></tr>`,
  );
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table>`;
}

/** 个人来信：只有文字，没有版式 */
export function renderLetter(paragraphs: readonly string[]): string {
  return `<div style="font-family:${FONT_STACK};font-size:15px;line-height:1.8;">${paragraphs.map((paragraph) => `<p style="margin:0 0 12px;">${paragraph}</p>`).join('')}</div>`;
}

export function renderQuote(attribution: string, html: string): string {
  return `<blockquote type="cite" style="margin:18px 0 0;padding-left:14px;border-left:2px solid #c9ced4;color:#5c6570;"><div>${attribution}</div>${html}</blockquote>`;
}

import { PRODUCT_NAME } from '@volant/shared/brand';
import { escapeHtml } from '../mail/text/html-text.ts';
import type { OAuthCallbackOutcome } from '../services/oauth-service.ts';

const PAGE_STYLE = `
  :root { color-scheme: light dark; --livery: #1534d1; --signal: #ff4b2b; --paper: light-dark(#fff, #131726); --ink: light-dark(#0b1230, #eaedfb); --muted: light-dark(#434b6b, #b1b8d2); }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: light-dark(var(--livery), #04060f); color: var(--ink);
    font: 15px/1.7 "Segoe UI Variable Text", -apple-system, "PingFang SC", "Microsoft YaHei UI", sans-serif; }
  main { position: relative; overflow: hidden; box-sizing: border-box; width: min(440px, calc(100vw - 48px)); padding: 46px 38px 40px; background: var(--paper); border-radius: 14px; }
  main::before { content: ""; position: absolute; inset: 0 0 auto; height: 8px;
    background: repeating-linear-gradient(-14deg, var(--signal) 0 16px, transparent 16px 24px, var(--livery) 24px 40px, transparent 40px 48px); }
  main.is-failed::before { background: var(--signal); }
  h1 { margin: 0 0 12px; font: 900 28px/1.3 Bahnschrift, "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif; }
  p { margin: 0; color: var(--muted); }
  small { display: block; margin-top: 16px; color: var(--muted); overflow-wrap: anywhere; }
`;

function describeHeading({ issuerName, failure }: OAuthCallbackOutcome): string {
  if (!failure) {
    return `${issuerName} 账户已授权`;
  }
  // 授权本身已经成功，只是还要去启用接口
  return failure.code === 'MAIL_API_DISABLED' ? '还差一步' : '授权没有完成';
}

/** 授权完成后停留在系统浏览器里的页面，告诉用户下一步回到哪里 */
export function renderOAuthResultPage(outcome: OAuthCallbackOutcome): string {
  const { failure } = outcome;
  const heading = describeHeading(outcome);
  const description = failure ? failure.message : `可以关闭这个页面，回到 ${PRODUCT_NAME} 继续。`;
  const detail = failure?.detail ? `<small>${escapeHtml(failure.detail)}</small>` : '';
  return `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${heading} · ${PRODUCT_NAME}</title><style>${PAGE_STYLE}</style></head>
<body><main class="${failure ? 'is-failed' : ''}"><h1>${heading}</h1><p>${escapeHtml(description)}</p>${detail}</main></body>
</html>`;
}

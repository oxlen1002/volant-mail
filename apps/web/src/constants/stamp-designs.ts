import type { ProviderId } from '@volant/shared/providers';

export interface StampDesign {
  /** 票面底色 */
  background: string;
  /** 票面文字颜色 */
  ink: string;
  /** 票面上方的西文铭记 */
  inscription: string;
  /** 主图，绘制在 48×48 的画布上 */
  artwork: string;
}

const NUMERAL_STYLE = 'font-family="Bahnschrift, DIN Condensed, Arial Narrow, sans-serif" font-weight="700" text-anchor="middle"';

/**
 * 每个服务商一枚邮票。
 * 图案为统一风格的原创几何插画，用配色与意象帮助辨认，不直接使用各家的商标文件。
 */
export const STAMP_DESIGNS: Record<ProviderId, StampDesign> = {
  gmail: {
    background: '#f3e7d8',
    ink: '#8f3226',
    inscription: 'GMAIL',
    artwork: `
      <rect x="4" y="9" width="40" height="30" rx="3" fill="#fffdf8"/>
      <path d="M4 14v22a3 3 0 0 0 3 3h5V20z" fill="#4a7bd0"/>
      <path d="M44 14v22a3 3 0 0 1-3 3h-5V20z" fill="#3f9b63"/>
      <path d="M12 20V10.4L24 19.6 36 10.4V20L24 29.2z" fill="#d9483b"/>
      <path d="M4 14v-1.6c0-3.3 3.8-5.2 6.5-3.2L12 10.4V20z" fill="#b63a2f"/>
      <path d="M44 14v-1.6c0-3.3-3.8-5.2-6.5-3.2L36 10.4V20z" fill="#e9b23a"/>`,
  },
  qq: {
    background: '#c5dcec',
    ink: '#1c4770',
    inscription: 'QQ MAIL',
    artwork: `
      <ellipse cx="24" cy="24" rx="13.5" ry="17.5" fill="#1f2a33"/>
      <path d="M11.4 24C7.6 28.6 6 33 7.4 35c1 1.3 3.2-.4 5-3.6zM36.6 24c3.8 4.6 5.4 9 4 11-1 1.3-3.2-.4-5-3.6z" fill="#1f2a33"/>
      <ellipse cx="24" cy="30.5" rx="9.6" ry="10.5" fill="#fffdf8"/>
      <ellipse cx="19.8" cy="15.8" rx="3" ry="4.2" fill="#fff"/>
      <ellipse cx="28.2" cy="15.8" rx="3" ry="4.2" fill="#fff"/>
      <circle cx="20.7" cy="16.6" r="1.4" fill="#1f2a33"/>
      <circle cx="27.3" cy="16.6" r="1.4" fill="#1f2a33"/>
      <path d="M16.4 21.6c4.4 1.9 10.8 1.9 15.2 0-1.2 3.6-4.2 5-7.6 5s-6.4-1.4-7.6-5z" fill="#eea02f"/>
      <path d="M11.6 26c7.6 4.3 17.2 4.3 24.8 0l1.2 4.3c-8.4 4.6-18.8 4.6-27.2 0z" fill="#d0402f"/>
      <path d="M15.2 31.9l5.2 1.3-1.2 6.8-4.9-1.2z" fill="#b63326"/>
      <path d="M13 41.6c2.2-2 7.8-1.8 10 .4-1.2 2.2-8.8 2.2-10-.4zM35 41.6c-2.2-2-7.8-1.8-10 .4 1.2 2.2 8.8 2.2 10-.4z" fill="#eea02f"/>`,
  },
  'netease-163': {
    background: '#c23c2b',
    ink: '#ffeede',
    inscription: 'NETEASE',
    artwork: `
      <g fill="none" stroke="#f2a08f" stroke-width="1.1">
        <path d="M1 9h46M1 40h46"/>
        <path d="M1 12.5h46M1 36.5h46" stroke-opacity=".5"/>
      </g>
      <text x="24" y="33.3" font-size="26.5" letter-spacing="-.4" fill="#fff6ec" ${NUMERAL_STYLE}>163</text>`,
  },
  'netease-126': {
    background: '#2f7758',
    ink: '#eef7e6',
    inscription: 'NETEASE',
    artwork: `
      <g fill="none" stroke="#8fc4a5" stroke-width="1.1">
        <circle cx="24" cy="24.5" r="21"/>
        <circle cx="24" cy="24.5" r="18.3" stroke-opacity=".5"/>
      </g>
      <rect x="0" y="14.5" width="48" height="20" fill="#2f7758"/>
      <text x="24" y="33.3" font-size="26.5" letter-spacing="-.4" fill="#f4fae9" ${NUMERAL_STYLE}>126</text>`,
  },
  icloud: {
    background: '#a9cbe6',
    ink: '#1f4d78',
    inscription: 'ICLOUD',
    artwork: `
      <circle cx="33.5" cy="15.5" r="7.5" fill="#f4c65c"/>
      <path d="M13.5 38h22a8.3 8.3 0 0 0 1.5-16.5A11.5 11.5 0 0 0 14.8 19 9.5 9.5 0 0 0 13.5 38z" fill="#ffffff"/>
      <path d="M5.8 32.5h36M8.7 35.5h31" stroke="#8fbbdd" stroke-width="1.2" fill="none"/>`,
  },
  outlook: {
    background: '#1f5c9e',
    ink: '#e6f0fb',
    inscription: 'OUTLOOK',
    artwork: `
      <rect x="16" y="7" width="27" height="33" rx="2.5" fill="#6fb0e6"/>
      <path d="M16 7h13.5v11H16z" fill="#3d8fd9"/>
      <path d="M29.5 18H43v10H29.5z" fill="#3d8fd9"/>
      <path d="M16 25l13.5 9L43 25v12.5a2.5 2.5 0 0 1-2.5 2.5h-22a2.5 2.5 0 0 1-2.5-2.5z" fill="#d8ebfa"/>
      <rect x="4" y="13.5" width="22" height="22" rx="2.8" fill="#0f3f75"/>
      <ellipse cx="15" cy="24.5" rx="5.3" ry="6.2" fill="none" stroke="#fff" stroke-width="2.9"/>`,
  },
  fastmail: {
    background: '#2d3a68',
    ink: '#dfe5ff',
    inscription: 'FASTMAIL',
    artwork: `
      <g transform="translate(5.5 0) skewX(-12)">
        <rect x="18" y="12.5" width="29" height="22" rx="2.6" fill="#fffdf8"/>
        <path d="M19 14.5l13.5 10.5L46 14.5" fill="none" stroke="#2d3a68" stroke-width="2.3" stroke-linejoin="round"/>
      </g>
      <path d="M5 17.5h9M1.5 24h10M4 30.5h6" stroke="#ffb950" stroke-width="2.5" stroke-linecap="round" fill="none"/>`,
  },
  yahoo: {
    background: '#5f2d86',
    ink: '#f4e8ff',
    inscription: 'YAHOO',
    artwork: `
      <path d="M4.5 11h9.3l5.4 11.6L24.7 11h8.9L20.9 39.5h-8.7l3-6.6z" fill="#fff"/>
      <path d="M36.2 9h8.3l-5.6 17.5h-6.2z" fill="#ffcf5a"/>
      <circle cx="33.6" cy="34.6" r="4.3" fill="#ffcf5a"/>`,
  },
  yandex: {
    background: '#efc84f',
    ink: '#7c1d12',
    inscription: 'YANDEX',
    artwork: `
      <circle cx="24" cy="24" r="18" fill="#cf3726"/>
      <path d="M28.3 37V12.6h-4.1c-5 0-8 2.6-8 6.9 0 3.5 1.7 5.5 4.7 7.5L15.7 37h4.9l5.7-10.2-2-1.3c-2.4-1.7-3.6-3-3.6-5.7 0-2.4 1.4-3.6 3.6-3.6h-.4V37z" fill="#fff7e8" fill-rule="evenodd"/>`,
  },
  'tencent-exmail': {
    background: '#d5e3f2',
    ink: '#1e4c7c',
    inscription: 'EXMAIL',
    artwork: `
      <path d="M7 40V13.5L21 7v33z" fill="#2c67a8"/>
      <path d="M21 40V16h19v24z" fill="#5e9bd6"/>
      <g fill="#d5e3f2">
        <path d="M11 16.8h2.4v3H11zM15.4 15h2.4v3h-2.4zM11 22.5h2.4v3H11zM15.4 21.5h2.4v3h-2.4zM11 28.2h2.4v3H11zM15.4 28h2.4v3h-2.4z"/>
      </g>
      <rect x="18.5" y="23" width="25" height="18" rx="2.2" fill="#fffdf8"/>
      <path d="M19.5 25l11.5 8.5L42.5 25" fill="none" stroke="#2c67a8" stroke-width="2" stroke-linejoin="round"/>`,
  },
  'aliyun-qiye': {
    background: '#e5802b',
    ink: '#fff4e4',
    inscription: 'ALIMAIL',
    artwork: `
      <g fill="none" stroke="#fffaf2" stroke-width="4.2" stroke-linejoin="round">
        <path d="M19.5 12.5h-7a5.5 5.5 0 0 0-5.5 5.5v12a5.5 5.5 0 0 0 5.5 5.5h7"/>
        <path d="M28.5 12.5h7A5.5 5.5 0 0 1 41 18v12a5.5 5.5 0 0 1-5.5 5.5h-7"/>
      </g>
      <path d="M17 24h14" stroke="#7a3a08" stroke-width="3.6" fill="none"/>`,
  },
  feishu: {
    background: '#dcefe9',
    ink: '#14595c',
    inscription: 'FEISHU · LARK',
    artwork: `
      <path d="M5 16.5c6.5 8.5 13.5 13 22.5 15 5 1 9.5-.8 12.5-5-1.8 8.2-8.2 14-16.7 14C13.5 40.5 5.7 33.5 5 16.5z" fill="#2f7de1"/>
      <path d="M13 7.5h14.5c3.2 3.2 5.2 7.4 6.3 11.8-4.2 1-7.4 3.2-10.6 6.3C20 18.3 17 13 13 7.5z" fill="#22b3a2"/>
      <path d="M23.2 25.6c5-6.3 11.6-9.5 20.8-7.6-3.2 2.2-4.3 5.3-6.4 8.5-3.2 5.2-7.4 7.3-12.6 5.2-3.2-1-6.3-2-8.4-4.1 2.2 0 4.4-1 6.6-2z" fill="#15417e"/>`,
  },
  zoho: {
    background: '#f2ebdd',
    ink: '#3d4a5c',
    inscription: 'ZOHO MAIL',
    artwork: `
      <g fill="none" stroke-width="3.3" stroke-linejoin="round">
        <rect x="4" y="18.5" width="13" height="13" rx="1.5" stroke="#cf3b2b" transform="rotate(-9 10.5 25)"/>
        <rect x="13.5" y="15.5" width="13" height="13" rx="1.5" stroke="#35915b" transform="rotate(12 20 22)"/>
        <rect x="22.5" y="18" width="13" height="13" rx="1.5" stroke="#2f74c0" transform="rotate(-6 29 24.5)"/>
        <rect x="31" y="16" width="12.5" height="12.5" rx="1.5" stroke="#e3a32c" transform="rotate(7 37 22)"/>
      </g>
      <path d="M8 38h32" stroke="#3d4a5c" stroke-width="1.2" stroke-opacity=".5"/>`,
  },
  custom: {
    background: '#0f5c55',
    ink: '#e3f2ee',
    inscription: 'IMAP · SMTP',
    artwork: `
      <path d="M12 14.5C12 9 17 5.5 24 5.5S36 9 36 14.5z" fill="#8fcabd"/>
      <rect x="13" y="14.5" width="22" height="26" fill="#e8f4f0"/>
      <rect x="10.5" y="13" width="27" height="3" rx="1.5" fill="#5fae9f"/>
      <rect x="17" y="19.5" width="14" height="3" rx="1.5" fill="#0f5c55"/>
      <rect x="17.5" y="26" width="13" height="9" rx="1" fill="none" stroke="#0f5c55" stroke-width="1.5"/>
      <path d="M17.8 27l6.2 4.3L30.2 27" fill="none" stroke="#0f5c55" stroke-width="1.5"/>
      <rect x="10.5" y="40.5" width="27" height="3.2" rx="1" fill="#5fae9f"/>`,
  },
};

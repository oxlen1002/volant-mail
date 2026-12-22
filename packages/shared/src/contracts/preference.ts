import { Type, type Static } from 'typebox';
import { AI_LANGUAGES } from '../ai/languages.ts';

export const PreferencesSchema = Type.Object({
  theme: Type.Union([Type.Literal('system'), Type.Literal('light'), Type.Literal('dark')]),
  density: Type.Union([Type.Literal('comfortable'), Type.Literal('compact')]),
  /** 界面动画：system 跟随操作系统的“动画效果”开关 */
  motion: Type.Union([Type.Literal('system'), Type.Literal('full'), Type.Literal('reduced')]),
  readerFontSize: Type.Integer({ minimum: 13, maximum: 22 }),
  remoteImages: Type.Union([Type.Literal('ask'), Type.Literal('always')]),
  /** 打开邮件后多久标为已读；-1 表示不自动标记 */
  markReadDelayMs: Type.Union([Type.Literal(0), Type.Literal(2000), Type.Literal(5000), Type.Literal(-1)]),
  undoSendSeconds: Type.Union([Type.Literal(0), Type.Literal(5), Type.Literal(10), Type.Literal(20)]),
  desktopNotifications: Type.Boolean(),
  proxyUrl: Type.String({ maxLength: 300, pattern: '^$|^(https?|socks|socks4|socks4a|socks5)://[^\\s]+$' }),
  microsoftClientId: Type.String({ maxLength: 64, pattern: '^$|^[0-9a-fA-F-]{36}$' }),
  /** AI 总结与译文使用的语言 */
  aiLanguage: Type.Enum(AI_LANGUAGES),
  /** 关闭窗口后继续在后台收信，由托盘图标代表。只对打包后的桌面程序有意义，见 SystemInfoDto.hasDesktopHost */
  runsInBackground: Type.Boolean(),
  /** 登录系统后自动在后台启动 */
  launchesAtLogin: Type.Boolean(),
  /** 第一次转入后台时已经说明过，不再重复 */
  isBackgroundExplained: Type.Boolean(),
});
export type Preferences = Static<typeof PreferencesSchema>;

export const UpdatePreferencesBodySchema = Type.Partial(PreferencesSchema);
export type UpdatePreferencesBody = Static<typeof UpdatePreferencesBodySchema>;

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  density: 'comfortable',
  motion: 'system',
  readerFontSize: 15,
  remoteImages: 'ask',
  markReadDelayMs: 0,
  undoSendSeconds: 5,
  desktopNotifications: true,
  proxyUrl: '',
  microsoftClientId: '',
  aiLanguage: 'zh-Hans',
  runsInBackground: true,
  launchesAtLogin: false,
  isBackgroundExplained: false,
};

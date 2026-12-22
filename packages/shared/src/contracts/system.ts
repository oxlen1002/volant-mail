import { Type, type Static } from 'typebox';
import type { MessageSummaryDto } from './message.ts';

export const OpenExternalBodySchema = Type.Object({
  url: Type.String({ minLength: 1, maxLength: 4096, pattern: '^https?://' }),
});
export type OpenExternalBody = Static<typeof OpenExternalBodySchema>;

export const TrustSenderBodySchema = Type.Object({
  address: Type.String({ minLength: 3, maxLength: 254 }),
});
export type TrustSenderBody = Static<typeof TrustSenderBodySchema>;

export interface SystemInfoDto {
  version: string;
  dataDir: string;
  databaseBytes: number;
  cachedMessageCount: number;
  cachedBodyCount: number;
  keyStorage: 'system-keychain' | 'local-file';
  /** 由桌面程序启动，有托盘图标与系统通知，关掉窗口后可以留在后台。直接用 Node.js 运行时没有 */
  hasDesktopHost: boolean;
}

/** 用户在托盘图标或系统通知上的操作，需要由界面完成 */
export type DesktopRequestDto = { kind: 'compose' } | { kind: 'open-message'; message: MessageSummaryDto };

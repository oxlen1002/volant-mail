import type { DesktopRequestDto, Preferences, SystemInfoDto, UpdatePreferencesBody } from '@volant/shared/contracts';
import { httpClient } from './http-client.ts';

export const systemApi = {
  getInfo: () => httpClient.get<SystemInfoDto>('/system/info'),
  /** 外部链接一律交给系统浏览器，Volant Mail 自己的窗口不离开本机页面 */
  openExternal: (url: string) => httpClient.post('/system/open-external', { url }),
  clearBodyCache: () => httpClient.delete<SystemInfoDto>('/system/body-cache'),
  /** 领取用户在托盘或系统通知上的操作；没有，或已被另一个窗口领走时返回 null */
  claimDesktopRequest: () => httpClient.post<DesktopRequestDto | null>('/desktop/requests/claim'),
  getPreferences: () => httpClient.get<Preferences>('/preferences'),
  updatePreferences: (changes: UpdatePreferencesBody) => httpClient.patch<Preferences>('/preferences', changes),
  trustSender: (address: string) => httpClient.post('/trusted-senders', { address }),
};

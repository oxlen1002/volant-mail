import type { Preferences, SystemInfoDto, UpdatePreferencesBody } from '@volant/shared/contracts';
import { httpClient } from './http-client.ts';

export const systemApi = {
  getInfo: () => httpClient.get<SystemInfoDto>('/system/info'),
  /** 外部链接一律交给系统浏览器，函达自己的窗口不离开本机页面 */
  openExternal: (url: string) => httpClient.post('/system/open-external', { url }),
  clearBodyCache: () => httpClient.delete<SystemInfoDto>('/system/body-cache'),
  getPreferences: () => httpClient.get<Preferences>('/preferences'),
  updatePreferences: (changes: UpdatePreferencesBody) => httpClient.patch<Preferences>('/preferences', changes),
  trustSender: (address: string) => httpClient.post('/trusted-senders', { address }),
};

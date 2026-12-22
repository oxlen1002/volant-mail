import type {
  AccountDto,
  CreateAccountBody,
  OAuthStartDto,
  OutgoingChannel,
  ProviderDiscoveryDto,
  StartGoogleOAuthBody,
  StartMicrosoftOAuthBody,
  UpdateAccountBody,
  WebSendAuthorizationDto,
} from '@volant/shared/contracts';
import { httpClient } from './http-client.ts';

export const accountApi = {
  list: () => httpClient.get<AccountDto[]>('/accounts'),
  discover: (email: string, signal?: AbortSignal) => httpClient.post<ProviderDiscoveryDto>('/accounts/discover', { email }, { signal }),
  create: (body: CreateAccountBody) => httpClient.post<AccountDto>('/accounts', body),
  update: (accountId: string, changes: UpdateAccountBody) => httpClient.patch<AccountDto>(`/accounts/${accountId}`, changes),
  updateCredential: (accountId: string, password: string) => httpClient.put(`/accounts/${accountId}/credential`, { password }),
  remove: (accountId: string) => httpClient.delete(`/accounts/${accountId}`),
  synchronize: (accountId: string) => httpClient.post(`/accounts/${accountId}/sync`),
  getWebSendAuthorization: (accountId: string) => httpClient.get<WebSendAuthorizationDto>(`/accounts/${accountId}/web-send-authorization`),
  selectOutgoingChannel: (accountId: string, channel: OutgoingChannel) => httpClient.put<AccountDto>(`/accounts/${accountId}/outgoing-channel`, { channel }),
  startMicrosoftOAuth: (body: StartMicrosoftOAuthBody) => httpClient.post<OAuthStartDto>('/oauth/microsoft/start', body),
  startGoogleOAuth: (body: StartGoogleOAuthBody) => httpClient.post<OAuthStartDto>('/oauth/google/start', body),
};

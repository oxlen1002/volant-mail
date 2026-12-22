import type { AiServiceId } from '@volant/shared/ai';
import type {
  AiSettingsDto,
  SaveAiConnectionBody,
  SummarizeMessageBody,
  SummaryEvent,
  TranslateMessageBody,
  TranslationEvent,
} from '@volant/shared/contracts';
import { httpClient } from './http-client.ts';

export const aiApi = {
  getSettings: () => httpClient.get<AiSettingsDto>('/ai/settings'),
  /** 后端会先用真实请求验证，通过后才保存并启用 */
  saveConnection: (serviceId: AiServiceId, body: SaveAiConnectionBody) => httpClient.put<AiSettingsDto>(`/ai/connections/${serviceId}`, body),
  removeConnection: (serviceId: AiServiceId) => httpClient.delete<AiSettingsDto>(`/ai/connections/${serviceId}`),
  activateConnection: (serviceId: AiServiceId) => httpClient.post<AiSettingsDto>(`/ai/connections/${serviceId}/activate`),
  listModels: (serviceId: AiServiceId) => httpClient.get<string[]>(`/ai/connections/${serviceId}/models`),
  summarize: (messageId: number, body: SummarizeMessageBody, signal: AbortSignal) =>
    httpClient.stream<SummaryEvent>(`/messages/${messageId}/summary`, body, signal),
  translate: (messageId: number, body: TranslateMessageBody, signal: AbortSignal) =>
    httpClient.stream<TranslationEvent>(`/messages/${messageId}/translation`, body, signal),
};

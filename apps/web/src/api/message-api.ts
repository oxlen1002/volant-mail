import type {
  FolderDto,
  ListMessagesQuery,
  MessageDetailDto,
  MessagePageDto,
  MessageSummaryDto,
  MessageView,
  MoveMessagesBody,
  OperationReceiptDto,
  RemoteSearchBody,
  RemoteSearchResultDto,
  UpdateFlagsBody,
} from '@volant/shared/contracts';
import { httpClient } from './http-client.ts';

export const messageApi = {
  listFolders: () => httpClient.get<FolderDto[]>('/folders'),
  list: (query: ListMessagesQuery, signal?: AbortSignal) => httpClient.get<MessagePageDto>('/messages', { query: { ...query }, signal }),
  getDetail: (messageId: number, signal?: AbortSignal) => httpClient.get<MessageDetailDto>(`/messages/${messageId}`, { signal }),
  getThread: (messageId: number, signal?: AbortSignal) => httpClient.get<MessageSummaryDto[]>(`/messages/${messageId}/thread`, { signal }),

  refresh: (view: MessageView) => httpClient.post('/messages/refresh', view),
  loadOlder: (view: MessageView) => httpClient.post('/messages/load-older', view),
  searchRemotely: (body: RemoteSearchBody, signal?: AbortSignal) =>
    httpClient.post<RemoteSearchResultDto>('/messages/remote-search', body, { signal }),

  updateFlags: (body: UpdateFlagsBody) => httpClient.post('/messages/flags', body),
  markAllRead: (view: MessageView) => httpClient.post('/messages/mark-all-read', view),
  move: (body: MoveMessagesBody) => httpClient.post<OperationReceiptDto>('/messages/move', body),
  deletePermanently: (messageIds: number[]) => httpClient.post<OperationReceiptDto>('/messages/delete', { messageIds }),
  undoOperation: (batchId: string) => httpClient.delete(`/operations/${batchId}`),
};

export function getAttachmentUrl(messageId: number, attachmentId: number, { isDownload = false } = {}): string {
  return `/api/messages/${messageId}/attachments/${attachmentId}/content${isDownload ? '?download=true' : ''}`;
}

export function getMessageSourceUrl(messageId: number): string {
  return `/api/messages/${messageId}/source`;
}

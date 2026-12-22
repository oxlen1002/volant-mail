import type { ContactDto, CreateDraftBody, DraftAttachmentDto, DraftDto, UpdateDraftBody } from '@volant/shared/contracts';
import { httpClient } from './http-client.ts';

export const draftApi = {
  list: () => httpClient.get<DraftDto[]>('/drafts'),
  create: (body: CreateDraftBody) => httpClient.post<DraftDto>('/drafts', body),
  update: (draftId: string, changes: UpdateDraftBody) => httpClient.patch<DraftDto>(`/drafts/${draftId}`, changes),
  remove: (draftId: string) => httpClient.delete(`/drafts/${draftId}`),
  send: (draftId: string) => httpClient.post<DraftDto>(`/drafts/${draftId}/send`),
  cancelSend: (draftId: string) => httpClient.post<DraftDto>(`/drafts/${draftId}/cancel-send`),

  uploadAttachment: (draftId: string, file: File, isInline: boolean) => {
    const form = new FormData();
    form.set('file', file, file.name);
    return httpClient.post<DraftAttachmentDto>(`/drafts/${draftId}/attachments`, form, { query: { inline: isInline } });
  },
  removeAttachment: (draftId: string, attachmentId: string) => httpClient.delete(`/drafts/${draftId}/attachments/${attachmentId}`),

  suggestContacts: (keyword: string, signal?: AbortSignal) => httpClient.get<ContactDto[]>('/contacts/suggest', { query: { keyword }, signal }),
};

export function getDraftAttachmentUrl(draftId: string, attachmentId: string): string {
  return `/api/drafts/${draftId}/attachments/${attachmentId}/content`;
}

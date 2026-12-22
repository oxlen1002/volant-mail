export type FolderRole = 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash' | 'all' | 'flagged';

export interface FolderDto {
  id: number;
  accountId: string;
  path: string;
  name: string;
  depth: number;
  role: FolderRole | null;
  totalCount: number;
  unreadCount: number;
}

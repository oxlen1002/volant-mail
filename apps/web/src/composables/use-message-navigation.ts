import type { MessageSummaryDto } from '@volant/shared/contracts';
import { useRouter } from 'vue-router';
import { useMailboxStore } from '../stores/mailbox-store.ts';

/** 从通知、命令面板等列表以外的地方打开一封信：先切换到它所在的文件夹，再打开 */
export function useMessageNavigation(): (message: MessageSummaryDto) => Promise<void> {
  const router = useRouter();
  const mailbox = useMailboxStore();
  return async (message) => {
    const isInbox = message.folderRole === 'inbox';
    await router.push(isInbox ? { name: 'mail', params: { scope: 'inbox' } } : { name: 'folder', params: { folderId: message.folderId } });
    mailbox.requestOpen(message);
  };
}

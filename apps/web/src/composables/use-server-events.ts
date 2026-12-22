import { onScopeDispose } from 'vue';
import { eventStream } from '../api/event-stream.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useComposerStore } from '../stores/composer-store.ts';
import { useConnectionStore } from '../stores/connection-store.ts';
import { useDraftStore } from '../stores/draft-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { useMailboxStore } from '../stores/mailbox-store.ts';
import { useReaderStore } from '../stores/reader-store.ts';
import { useToastStore } from '../stores/toast-store.ts';
import { showMailNotification } from './use-desktop-notifications.ts';
import { useMessageNavigation } from './use-message-navigation.ts';

/** 把服务端推送的变化分发到各个状态，整个应用只调用一次 */
export function useServerEvents(): void {
  const showMessage = useMessageNavigation();
  const accounts = useAccountStore();
  const composer = useComposerStore();
  const connection = useConnectionStore();
  const drafts = useDraftStore();
  const folders = useFolderStore();
  const mailbox = useMailboxStore();
  const reader = useReaderStore();
  const toasts = useToastStore();

  function isInCurrentView(accountId: string, folderId: number): boolean {
    const { scope, folderId: viewedFolderId, accountId: viewedAccountId } = mailbox.view;
    return scope === 'folder' ? viewedFolderId === folderId : !viewedAccountId || viewedAccountId === accountId;
  }

  const unsubscribers = [
    eventStream.on('account.updated', ({ account }) => accounts.upsert(account)),
    eventStream.on('account.removed', ({ accountId }) => {
      accounts.removeLocally(accountId);
      folders.removeAccount(accountId);
      drafts.removeAccount(accountId);
      mailbox.scheduleReload();
    }),
    eventStream.on('folders.changed', () => folders.scheduleReload()),
    eventStream.on('messages.changed', ({ accountId, folderId }) => {
      if (isInCurrentView(accountId, folderId)) {
        mailbox.scheduleReload();
      }
      if (reader.summary?.accountId === accountId) {
        reader.scheduleFollowChanges();
      }
    }),
    eventStream.on('messages.received', ({ accountId, messages }) => {
      showMailNotification(messages, accounts.accountById.get(accountId) ?? null, (message) => void showMessage(message));
    }),
    eventStream.on('draft.updated', ({ draft }) => {
      drafts.upsert(draft);
      if (draft.status === 'failed') {
        toasts.danger(`没有寄出：${draft.failure?.message ?? '原因未知'}`, {
          key: `delivery-${draft.id}`,
          detail: draft.failure?.detail ?? null,
          durationMs: null,
          action: { label: '打开草稿', run: () => composer.openDraft(draft) },
        });
      } else if (draft.status === 'queued' && draft.failure) {
        toasts.info('网络不通，恢复后会自动寄出', { key: `delivery-${draft.id}` });
      } else if (draft.status === 'sending') {
        toasts.info('正在寄出…', { key: `delivery-${draft.id}`, durationMs: null });
      }
    }),
    eventStream.on('draft.sent', ({ draftId, subject, rejectedRecipients }) => {
      drafts.removeLocally(draftId);
      if (rejectedRecipients.length > 0) {
        toasts.danger(`邮件已寄出，但有 ${rejectedRecipients.length} 位收件人被拒收`, { key: `delivery-${draftId}`, detail: rejectedRecipients.join('、'), durationMs: null });
      } else {
        toasts.success(subject ? `已寄出：${subject}` : '已寄出', { key: `delivery-${draftId}` });
      }
    }),
    eventStream.on('draft.removed', ({ draftId }) => drafts.removeLocally(draftId)),
    eventStream.on('operation.failed', ({ accountId, failure }) => {
      const email = accounts.accountById.get(accountId)?.email ?? '';
      toasts.danger(`${email} 的一项操作没有同步到服务器`, { detail: [failure.message, failure.detail].filter(Boolean).join(' · ') });
    }),
  ];
  onScopeDispose(() => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
  });

  eventStream.connect({
    onConnectionChange: (isConnected) => (connection.isServiceConnected = isConnected),
    onReconnected: () => {
      connection.resynchronize().catch(() => undefined);
      void mailbox.reload();
      reader.scheduleFollowChanges();
      composer.resumeSaving();
    },
    verifySession: connection.verifySession,
  });
}

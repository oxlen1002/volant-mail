import type { DraftDto } from '@volant/shared/contracts';
import type { ErrorCode } from '@volant/shared/errors';
import { onScopeDispose } from 'vue';
import { eventStream } from '../api/event-stream.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useComposerStore } from '../stores/composer-store.ts';
import { useConnectionStore } from '../stores/connection-store.ts';
import { useDraftStore } from '../stores/draft-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { useMailboxStore } from '../stores/mailbox-store.ts';
import { useReaderStore } from '../stores/reader-store.ts';
import { type ToastAction, useToastStore } from '../stores/toast-store.ts';
import { describeDeliveryDelay, findAccountRemedy, getDeliveryToastKey } from '../utils/delivery-failure.ts';
import { useAccountSettingsLink } from './use-account-settings-link.ts';
import { showMailNotification } from './use-desktop-notifications.ts';
import { useMessageNavigation } from './use-message-navigation.ts';

/** 把服务端推送的变化分发到各个状态，整个应用只调用一次 */
export function useServerEvents(): void {
  const showMessage = useMessageNavigation();
  const openAccountSettings = useAccountSettingsLink();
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

  /** 换一种发信方式或更新凭据才能寄出的，直接带用户过去；其余返回 null */
  function findRemedy({ accountId, failure }: DraftDto): ToastAction | null {
    const topic = findAccountRemedy(failure, accounts.accountById.get(accountId));
    return topic && { label: '去处理', run: () => openAccountSettings(accountId, topic) };
  }

  /** 正在自动重试的邮件，以及已经告诉过用户的原因 */
  const announcedDelays = new Map<string, ErrorCode>();

  function announceDelay(draft: DraftDto, failure: NonNullable<DraftDto['failure']>): void {
    // 每次重试都因为同样的原因失败，只在第一次提示，不反复打断用户
    if (announcedDelays.get(draft.id) === failure.code) {
      return;
    }
    announcedDelays.set(draft.id, failure.code);
    const key = getDeliveryToastKey(draft.id);
    const remedy = findRemedy(draft);
    if (remedy) {
      toasts.danger(`还没有寄出：${failure.message}`, { key, detail: failure.detail, durationMs: null, action: remedy });
    } else {
      toasts.info(describeDeliveryDelay(failure), { key, detail: failure.detail });
    }
  }

  function announceDelivery(draft: DraftDto): void {
    if (draft.status === 'queued' && draft.failure) {
      announceDelay(draft, draft.failure);
      return;
    }
    if (draft.status === 'sending') {
      if (!announcedDelays.has(draft.id)) {
        toasts.info('正在寄出…', { key: getDeliveryToastKey(draft.id), durationMs: null });
      }
      return;
    }
    announcedDelays.delete(draft.id);
    if (draft.status === 'failed') {
      toasts.danger(`没有寄出：${draft.failure?.message ?? '原因未知'}`, {
        key: getDeliveryToastKey(draft.id),
        detail: draft.failure?.detail ?? null,
        durationMs: null,
        action: findRemedy(draft) ?? { label: '打开草稿', run: () => composer.openDraft(draft) },
      });
    }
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
      announceDelivery(draft);
    }),
    eventStream.on('draft.sent', ({ draftId, subject, rejectedRecipients }) => {
      drafts.removeLocally(draftId);
      announcedDelays.delete(draftId);
      const key = getDeliveryToastKey(draftId);
      if (rejectedRecipients.length > 0) {
        toasts.danger(`邮件已寄出，但有 ${rejectedRecipients.length} 位收件人被拒收`, { key, detail: rejectedRecipients.join('、'), durationMs: null });
      } else {
        toasts.success(subject ? `已寄出：${subject}` : '已寄出', { key });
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

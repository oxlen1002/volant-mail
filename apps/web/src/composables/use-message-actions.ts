import type { MessageSummaryDto, MoveMessagesBody, OperationReceiptDto } from '@volant/shared/contracts';
import { describeFailure } from '../api/http-client.ts';
import { messageApi } from '../api/message-api.ts';
import { getFolderLabel } from '../constants/mail-views.ts';
import { useConfirmStore } from '../stores/confirm-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { useMailboxStore, type DepartureStyle, type MessageFlags } from '../stores/mailbox-store.ts';
import { useReaderStore } from '../stores/reader-store.ts';
import { useToastStore } from '../stores/toast-store.ts';
import { useLayout } from './use-layout.ts';

type MoveRole = Extract<MoveMessagesBody['target'], { kind: 'role' }>['role'];

const MOVE_ROLE_LABELS: Record<MoveRole, string> = {
  inbox: '收件箱',
  archive: '归档',
  junk: '垃圾邮件',
  trash: '已删除',
};

export interface MessageActions {
  open: (message: MessageSummaryDto) => void;
  openAdjacent: (step: 1 | -1) => void;
  setRead: (messageIds: number[], isRead: boolean) => Promise<void>;
  setStarred: (messageIds: number[], isStarred: boolean) => Promise<void>;
  moveToRole: (messageIds: number[], role: MoveRole) => Promise<void>;
  moveToFolder: (messageIds: number[], folderId: number) => Promise<void>;
  /** 先移到“已删除”；已经在那里时询问后彻底删除 */
  remove: (messages: MessageSummaryDto[]) => Promise<void>;
}

/** 列表、阅读区与快捷键共用的邮件操作：界面先行更新，失败时恢复并提示 */
export function useMessageActions(): MessageActions {
  const mailbox = useMailboxStore();
  const reader = useReaderStore();
  const folders = useFolderStore();
  const toasts = useToastStore();
  const confirmations = useConfirmStore();
  const { isSingleColumn } = useLayout();

  function reportFailure(error: unknown): void {
    const { message, detail } = describeFailure(error);
    toasts.danger(message, { detail });
    void mailbox.reload();
  }

  function open(message: MessageSummaryDto): void {
    mailbox.select(message.id);
    void reader.open(message);
  }

  function openAdjacent(step: 1 | -1): void {
    const adjacentId = mailbox.findAdjacentId(step);
    const adjacentMessage = adjacentId === null ? undefined : mailbox.messageById.get(adjacentId);
    if (adjacentMessage) {
      open(adjacentMessage);
    }
  }

  async function updateFlags(messageIds: number[], flags: MessageFlags): Promise<void> {
    if (messageIds.length === 0) {
      return;
    }
    mailbox.applyFlags(messageIds, flags);
    reader.applyFlags(messageIds, flags);
    try {
      await messageApi.updateFlags({ messageIds, ...flags });
    } catch (error) {
      reportFailure(error);
    }
  }

  /** 正在阅读的邮件被移走时接着显示下一封；单栏布局则回到列表 */
  function leaveRemovedMessages(messageIds: number[], style: DepartureStyle): void {
    const removedIds = new Set(messageIds);
    const isReadingRemoved = reader.messageId !== null && removedIds.has(reader.messageId);
    const neighborId = isReadingRemoved && !isSingleColumn.value ? mailbox.findNeighborId(removedIds) : null;
    const neighbor = neighborId === null ? null : (mailbox.messageById.get(neighborId) ?? null);
    mailbox.removeLocally(messageIds, style);
    if (!isReadingRemoved) {
      return;
    }
    if (neighbor) {
      open(neighbor);
    } else {
      mailbox.select(null);
      reader.close();
    }
  }

  function offerUndo(receipt: OperationReceiptDto, message: string): void {
    toasts.info(message, {
      key: 'message-operation',
      durationMs: Math.max(0, receipt.undoUntil - Date.now()),
      action: {
        label: '撤销',
        run: async () => {
          try {
            await messageApi.undoOperation(receipt.batchId);
            await mailbox.reload();
          } catch (error) {
            reportFailure(error);
          }
        },
      },
    });
  }

  async function move(messageIds: number[], target: MoveMessagesBody['target'], targetLabel: string): Promise<void> {
    if (messageIds.length === 0) {
      return;
    }
    leaveRemovedMessages(messageIds, target.kind === 'role' && target.role === 'trash' ? 'drop' : 'fly');
    try {
      const receipt = await messageApi.move({ messageIds, target });
      if (receipt.affectedCount === 0) {
        toasts.info(`邮件已经在“${targetLabel}”里了`);
        await mailbox.reload();
        return;
      }
      const countLabel = receipt.affectedCount > 1 ? `${receipt.affectedCount} 封邮件` : '';
      offerUndo(receipt, targetLabel === MOVE_ROLE_LABELS.trash ? `已删除${countLabel}` : `已移到“${targetLabel}”${countLabel && `：${countLabel}`}`);
    } catch (error) {
      reportFailure(error);
    }
  }

  async function deletePermanently(messageIds: number[]): Promise<void> {
    const isConfirmed = await confirmations.ask({
      title: messageIds.length > 1 ? `彻底删除 ${messageIds.length} 封邮件？` : '彻底删除这封邮件？',
      description: '邮件会从服务器上清除，之后无法恢复。',
      confirmLabel: '彻底删除',
      isDanger: true,
    });
    if (!isConfirmed) {
      return;
    }
    leaveRemovedMessages(messageIds, 'drop');
    try {
      offerUndo(await messageApi.deletePermanently(messageIds), '已彻底删除');
    } catch (error) {
      reportFailure(error);
    }
  }

  async function remove(messages: MessageSummaryDto[]): Promise<void> {
    const trashedMessages = messages.filter(({ folderRole }) => folderRole === 'trash');
    const otherMessages = messages.filter(({ folderRole }) => folderRole !== 'trash');
    if (otherMessages.length > 0) {
      await move(otherMessages.map(({ id }) => id), { kind: 'role', role: 'trash' }, MOVE_ROLE_LABELS.trash);
    }
    if (trashedMessages.length > 0) {
      await deletePermanently(trashedMessages.map(({ id }) => id));
    }
  }

  return {
    open,
    openAdjacent,
    setRead: (messageIds, isRead) => updateFlags(messageIds, { isRead }),
    setStarred: (messageIds, isStarred) => updateFlags(messageIds, { isStarred }),
    moveToRole: (messageIds, role) => move(messageIds, { kind: 'role', role }, MOVE_ROLE_LABELS[role]),
    moveToFolder: (messageIds, folderId) => {
      const folder = folders.folderById.get(folderId);
      return move(messageIds, { kind: 'folder', folderId }, folder ? getFolderLabel(folder) : '目标文件夹');
    },
    remove,
  };
}

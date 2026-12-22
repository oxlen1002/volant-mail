import type { AccountDto, SetupStep, SetupStepState } from './account.ts';
import type { FailureInfo } from './api-envelope.ts';
import type { DraftDto } from './draft.ts';
import type { MessageSummaryDto } from './message.ts';
import type { OAuthPurpose } from './oauth.ts';

/** 服务端通过 SSE 推送给界面的事件 */
export type ServerEvent =
  | { type: 'account.updated'; account: AccountDto }
  | { type: 'account.removed'; accountId: string }
  | { type: 'account.setup-progress'; setupId: string; step: SetupStep; state: SetupStepState; failure: FailureInfo | null }
  | { type: 'folders.changed'; accountId: string }
  | { type: 'messages.changed'; accountId: string; folderId: number }
  /** messages 由新到旧，只含最近的一部分；总数以 receivedCount 为准 */
  | { type: 'messages.received'; accountId: string; receivedCount: number; messages: MessageSummaryDto[] }
  | { type: 'draft.updated'; draft: DraftDto }
  | { type: 'draft.sent'; draftId: string; accountId: string; subject: string; rejectedRecipients: string[] }
  | { type: 'draft.removed'; draftId: string }
  | { type: 'operation.failed'; accountId: string; failure: FailureInfo }
  /** 用户在托盘或系统通知上有操作等着界面领取 */
  | { type: 'desktop.requested' }
  | {
      type: 'oauth.completed';
      flowId: string;
      purpose: OAuthPurpose;
      accountId: string | null;
      /** 授权成功时返回一次性 grantId 与微软确认的邮箱地址 */
      grantId: string | null;
      email: string | null;
      failure: FailureInfo | null;
    };

export type ServerEventType = ServerEvent['type'];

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
  | { type: 'messages.received'; accountId: string; messages: MessageSummaryDto[] }
  | { type: 'draft.updated'; draft: DraftDto }
  | { type: 'draft.sent'; draftId: string; accountId: string; subject: string; rejectedRecipients: string[] }
  | { type: 'draft.removed'; draftId: string }
  | { type: 'operation.failed'; accountId: string; failure: FailureInfo }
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

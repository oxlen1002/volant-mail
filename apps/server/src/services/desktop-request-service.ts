import type { DesktopRequestDto } from '@volant/shared/contracts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventBus } from '../events/event-bus.ts';
import { toMessageSummaryDto } from './message-dto.ts';

type DesktopRequest = { kind: 'compose' } | { kind: 'open-message'; messageId: number };

/** 窗口若一直没能打开，过后再打开时不应突然执行很久以前的操作 */
const REQUEST_LIFETIME_MS = 60_000;

interface PendingRequest {
  request: DesktopRequest;
  submittedAt: number;
}

/**
 * 用户在托盘或系统通知上的操作，要由界面完成，而窗口可能还没打开。
 * 因此先记下来再通知，由界面自己来领取；不放进启动地址，免得别的程序借地址指挥界面。
 */
export class DesktopRequestService {
  readonly #messages: MessageRepository;
  readonly #events: EventBus;
  #pending: PendingRequest | null = null;

  constructor(dependencies: { messages: MessageRepository; events: EventBus }) {
    this.#messages = dependencies.messages;
    this.#events = dependencies.events;
  }

  submit(request: DesktopRequest): void {
    this.#pending = { request, submittedAt: Date.now() };
    this.#events.publish({ type: 'desktop.requested' });
  }

  /** 只交出一次：开着多个窗口时，由最先来领的那个执行。邮件已经不在时返回 null */
  claim(): DesktopRequestDto | null {
    const pending = this.#pending;
    this.#pending = null;
    if (!pending || Date.now() - pending.submittedAt > REQUEST_LIFETIME_MS) {
      return null;
    }
    if (pending.request.kind === 'compose') {
      return pending.request;
    }
    const message = this.#messages.findById(pending.request.messageId);
    return message && { kind: 'open-message', message: toMessageSummaryDto(message) };
  }
}

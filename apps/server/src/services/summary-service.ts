import type { SummarizeMessageBody, SummaryEvent } from '@volant/shared/contracts';
import { buildMailTranscript, type MailTranscript, type TranscriptMessage } from '../ai/mail-transcript.ts';
import { buildSummarySystemPrompt, SUMMARY_PROMPT_VERSION } from '../ai/prompts/summary-prompt.ts';
import { createDeadlineSignal } from '../ai/response-timeout.ts';
import { AI_POLICY } from '../config/ai-policy.ts';
import type { AccountRepository } from '../database/repositories/account-repository.ts';
import type { AiResultRepository } from '../database/repositories/ai-result-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventOutlet } from '../events/event-outlet.ts';
import { htmlToPlainText } from '../mail/text/html-text.ts';
import { stripQuotedHistory } from '../mail/text/quoted-history.ts';
import type { SummaryRecord } from '../models/ai-record.ts';
import type { MessageRecord } from '../models/message-record.ts';
import { AppError } from '../utils/app-error.ts';
import { createContentHash } from '../utils/content-hash.ts';
import type { AiConnectionService } from './ai-connection-service.ts';
import type { MessageService } from './message-service.ts';

interface SummaryServiceDependencies {
  accounts: AccountRepository;
  messages: MessageRepository;
  results: AiResultRepository;
  messageService: MessageService;
  aiConnectionService: AiConnectionService;
}

export class SummaryService {
  readonly #dependencies: SummaryServiceDependencies;

  constructor(dependencies: SummaryServiceDependencies) {
    this.#dependencies = dependencies;
  }

  /** 总结一封邮件；有往来时连同前后的邮件一起总结 */
  async summarize(messageId: number, body: SummarizeMessageBody, outlet: EventOutlet<SummaryEvent>): Promise<void> {
    const { messages, results, aiConnectionService } = this.#dependencies;
    const message = messages.findById(messageId);
    if (!message) {
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    const activeAi = aiConnectionService.openActive();
    const transcript = await this.#readConversation(message, activeAi.maxInputLength);
    const sourceHash = createContentHash([String(SUMMARY_PROMPT_VERSION), body.language, transcript.text]);
    const savedSummary = body.isRefresh ? null : results.findSummary(sourceHash);
    if (savedSummary) {
      this.#replay(savedSummary, outlet);
      return;
    }

    let content = '';
    await activeAi.client.streamText(
      {
        system: buildSummarySystemPrompt(body.language),
        prompt: transcript.text,
        maxOutputTokens: activeAi.maxOutputTokens,
      },
      {
        signal: AbortSignal.any([outlet.signal, createDeadlineSignal(AI_POLICY.request.totalTimeoutMs)]),
        onText: (text) => {
          if (!content) {
            outlet.emit({
              type: 'started',
              serviceName: activeAi.serviceName,
              model: activeAi.model,
              messageCount: transcript.messageCount,
              isTruncated: transcript.isTruncated,
            });
          }
          content += text;
          outlet.emit({ type: 'delta', text });
        },
      },
    );
    if (!content.trim()) {
      throw new AppError('AI_RESPONSE_EMPTY');
    }
    const createdAt = Date.now();
    results.saveSummary({
      sourceHash,
      messageId,
      content,
      messageCount: transcript.messageCount,
      isTruncated: transcript.isTruncated,
      serviceName: activeAi.serviceName,
      model: activeAi.model,
      createdAt,
    });
    outlet.emit({ type: 'completed', createdAt });
  }

  #replay({ content, createdAt, ...summary }: SummaryRecord, { emit }: EventOutlet<SummaryEvent>): void {
    emit({
      type: 'started',
      serviceName: summary.serviceName,
      model: summary.model,
      messageCount: summary.messageCount,
      isTruncated: summary.isTruncated,
    });
    emit({ type: 'delta', text: content });
    emit({ type: 'completed', createdAt });
  }

  async #readConversation(message: MessageRecord, maxLength: number): Promise<MailTranscript> {
    const { accounts, messages } = this.#dependencies;
    const conversation = messages.listThread(message).slice(-AI_POLICY.summary.maxMessages);
    const transcriptMessages: TranscriptMessage[] = [];
    for (const [index, candidate] of conversation.entries()) {
      const text = await this.#readText(candidate);
      transcriptMessages.push({
        from: candidate.from,
        to: [...candidate.to, ...candidate.cc],
        subject: candidate.subject,
        sentAt: candidate.receivedAt,
        attachmentNames: messages.listAttachments(candidate.id).filter(({ isInline }) => !isInline).map(({ fileName }) => fileName),
        // 后面的邮件会重复引用前文；最早一封的引用是唯一的前情，需要保留
        text: index === 0 ? text : stripQuotedHistory(text),
      });
    }
    if (transcriptMessages.every(({ text }) => !text.trim())) {
      throw new AppError('MESSAGE_HAS_NO_TEXT');
    }
    const ownerAddress = accounts.findById(message.accountId)?.email ?? '';
    return buildMailTranscript(transcriptMessages, { ownerAddress, maxLength });
  }

  async #readText(message: MessageRecord): Promise<string> {
    const { html, text } = await this.#dependencies.messageService.loadBody(message);
    return html === null ? (text ?? '') : htmlToPlainText(html);
  }
}

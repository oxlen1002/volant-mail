import type { AiLanguage } from '@volant/shared/ai';
import type { TranslateMessageBody, TranslationEvent } from '@volant/shared/contracts';
import type { ErrorCode } from '@volant/shared/errors';
import { LIMITS } from '@volant/shared/limits';
import { buildTranslationPrompt, buildTranslationSystemPrompt } from '../ai/prompts/translation-prompt.ts';
import { createDeadlineSignal } from '../ai/response-timeout.ts';
import { createTranslationBatches, type NumberedSegment, TranslationReader } from '../ai/translation-batches.ts';
import { TranslationProgress } from '../ai/translation-progress.ts';
import { AI_POLICY } from '../config/ai-policy.ts';
import type { AiResultRepository } from '../database/repositories/ai-result-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import type { EventOutlet } from '../events/event-outlet.ts';
import { AppError } from '../utils/app-error.ts';
import { runConcurrently } from '../utils/async-control.ts';
import type { ActiveAi, AiConnectionService } from './ai-connection-service.ts';

/** 模型偶尔会漏译几段，补译一轮；仍然缺失就保留原文 */
const TRANSLATION_ROUNDS = 2;

/** 只影响个别段落的失败，不应让整封邮件的翻译中断 */
const SEGMENT_LEVEL_CODES: ReadonlySet<ErrorCode> = new Set(['AI_CONTENT_REFUSED']);

interface TranslationServiceDependencies {
  messages: MessageRepository;
  results: AiResultRepository;
  aiConnectionService: AiConnectionService;
}

interface TranslationJob {
  activeAi: ActiveAi;
  subject: string;
  language: AiLanguage;
  progress: TranslationProgress;
  signal: AbortSignal;
  onSegment: (segment: NumberedSegment) => void;
}

export class TranslationService {
  readonly #dependencies: TranslationServiceDependencies;

  constructor(dependencies: TranslationServiceDependencies) {
    this.#dependencies = dependencies;
  }

  /** 译好一段就返回并保存一段；译过的段落直接取用，不再消耗额度 */
  async translate(messageId: number, body: TranslateMessageBody, { emit, signal }: EventOutlet<TranslationEvent>): Promise<void> {
    const { messages, results, aiConnectionService } = this.#dependencies;
    const { language, segments } = body;
    const message = messages.findById(messageId);
    if (!message) {
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    if (segments.reduce((total, text) => total + text.length, 0) > LIMITS.translationTotalLength) {
      throw new AppError('VALIDATION_FAILED', { detail: '需要翻译的内容过长' });
    }
    const activeAi = aiConnectionService.openActive();
    const progress = new TranslationProgress(segments, (index, text) => emit({ type: 'segment', index, text }));
    for (const [sourceHash, text] of results.listTranslations(messageId, language)) {
      progress.complete(sourceHash, text);
    }
    await this.#translatePending({
      activeAi,
      subject: message.subject,
      language,
      progress,
      signal,
      onSegment: ({ index, text }) => {
        const sourceHash = progress.getHash(index);
        results.saveTranslation({ messageId, language, sourceHash, text });
        progress.complete(sourceHash, text);
      },
    });
    emit({ type: 'completed', missingCount: progress.missingCount });
  }

  async #translatePending(job: TranslationJob): Promise<void> {
    const { activeAi, progress } = job;
    const initialCount = progress.missingCount;
    // 一批失败后，同时进行的其他批次也要立即停下，不再消耗额度
    const failureController = new AbortController();
    const signal = AbortSignal.any([
      job.signal,
      failureController.signal,
      createDeadlineSignal(AI_POLICY.request.totalTimeoutMs),
    ]);
    let segmentFailure = new AppError('AI_RESPONSE_EMPTY');
    for (let round = 1; round <= TRANSLATION_ROUNDS && progress.missingCount > 0; round += 1) {
      const batches = createTranslationBatches(progress.pendingSegments);
      await runConcurrently(batches, activeAi.concurrency, async (batch) => {
        try {
          await this.#translateBatch({ ...job, signal }, batch);
        } catch (error) {
          if (error instanceof AppError && SEGMENT_LEVEL_CODES.has(error.code)) {
            segmentFailure = error;
            return;
          }
          failureController.abort(error);
          throw error;
        }
      });
    }
    if (initialCount > 0 && progress.missingCount === initialCount) {
      throw segmentFailure;
    }
  }

  async #translateBatch({ activeAi, subject, language, signal, onSegment }: TranslationJob, batch: NumberedSegment[]): Promise<void> {
    const reader = new TranslationReader(batch.map(({ index }) => index), onSegment);
    const result = await activeAi.client.streamText(
      {
        system: buildTranslationSystemPrompt(language),
        prompt: buildTranslationPrompt(subject, batch),
        maxOutputTokens: activeAi.maxOutputTokens,
      },
      { signal, onText: (text) => reader.push(text) },
    );
    reader.finish(result);
  }
}

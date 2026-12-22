import type { AiLanguage } from '@volant/shared/ai';
import { LIMITS } from '@volant/shared/limits';
import { defineStore } from 'pinia';
import { reactive, ref } from 'vue';
import { aiApi } from '../api/ai-api.ts';
import { describeFailure, isAbortError, type DisplayFailure } from '../api/http-client.ts';
import type { TranslationSources, TranslationView } from '../utils/mail-translation/translation-surface.ts';

const MAX_SESSIONS = 20;

export interface TranslationSession {
  language: AiLanguage;
  view: TranslationView;
  /** preparing：等待阅读区从正文里取出段落；离开邮件而暂停的，回来时也从这里重新开始 */
  phase: 'preparing' | 'translating' | 'completed' | 'stopped' | 'failed';
  /** 需要翻译的原文，按阅读顺序排列 */
  sources: Set<string>;
  /** 原文到译文。以文字而不是位置为键，正文因切换深浅色而重新排版后仍然对得上 */
  translations: Map<string, string>;
  /** 篇幅超过上限，后面的部分没有翻译 */
  isTruncated: boolean;
  failure: DisplayFailure | null;
}

export function isTranslationBusy({ phase }: TranslationSession): boolean {
  return phase === 'preparing' || phase === 'translating';
}

export function listMissingSources({ sources, translations }: TranslationSession): string[] {
  return [...sources].filter((source) => !translations.has(source));
}

/** 单次请求有段数与字数上限，超出的留到下一轮；至少取一段，保证每一轮都有进展 */
function takeWithinLimits(sources: readonly string[]): string[] {
  let totalLength = 0;
  const overflowIndex = sources.slice(0, LIMITS.translationSegments).findIndex(({ length }, index) => {
    totalLength += length;
    return index > 0 && totalLength > LIMITS.translationTotalLength;
  });
  return sources.slice(0, overflowIndex < 0 ? LIMITS.translationSegments : overflowIndex);
}

/**
 * 各封邮件的翻译。段落由阅读区从正文里取出后提交，译好一段就更新一段。
 * 离开邮件时暂停，不为没人看的内容消耗额度；译过的部分都留着，回来后自动接着译。
 */
export const useTranslationStore = defineStore('translation', () => {
  const sessions = reactive(new Map<number, TranslationSession>());
  const controllers = new Map<number, AbortController>();
  /** 在原文与译文之间切换时，回到上次用的那种译文视图 */
  const preferredView = ref<Exclude<TranslationView, 'original'>>('translated');

  function find(messageId: number | null): TranslationSession | null {
    return messageId === null ? null : (sessions.get(messageId) ?? null);
  }

  function open(messageId: number, language: AiLanguage): void {
    discard(messageId);
    sessions.set(messageId, {
      language,
      view: preferredView.value,
      phase: 'preparing',
      sources: new Set(),
      translations: new Map(),
      isTruncated: false,
      failure: null,
    });
    const oldestId = sessions.keys().next().value;
    if (sessions.size > MAX_SESSIONS && oldestId !== undefined) {
      discard(oldestId);
    }
  }

  function setView(messageId: number, view: TranslationView): void {
    const session = sessions.get(messageId);
    if (!session) {
      return;
    }
    session.view = view;
    if (view !== 'original') {
      preferredView.value = view;
    }
  }

  /** 一轮只提交尚未尝试过的段落：模型始终译不出的，不会没完没了地重试 */
  async function translateMissing(messageId: number, session: TranslationSession, signal: AbortSignal): Promise<void> {
    const attemptedSources = new Set<string>();
    const takePending = (): string[] => takeWithinLimits(listMissingSources(session).filter((source) => !attemptedSources.has(source)));
    for (let segments = takePending(); segments.length > 0; segments = takePending()) {
      segments.forEach((source) => attemptedSources.add(source));
      for await (const event of aiApi.translate(messageId, { language: session.language, segments }, signal)) {
        const source = event.type === 'segment' ? segments[event.index] : undefined;
        if (event.type === 'segment' && source !== undefined) {
          session.translations.set(source, event.text);
        }
      }
    }
  }

  async function run(messageId: number, session: TranslationSession): Promise<void> {
    const controller = new AbortController();
    controllers.set(messageId, controller);
    session.phase = 'translating';
    session.failure = null;
    let outcome: Pick<TranslationSession, 'phase' | 'failure'> = { phase: 'completed', failure: null };
    try {
      await translateMissing(messageId, session, controller.signal);
    } catch (error) {
      outcome = isAbortError(error) ? { phase: 'stopped', failure: null } : { phase: 'failed', failure: describeFailure(error) };
    }
    // 暂停之后可能已经有新的一轮接手，旧的一轮不能再改写状态
    if (controllers.get(messageId) === controller) {
      controllers.delete(messageId);
      Object.assign(session, outcome);
    }
  }

  /**
   * 提交取出的段落并开始翻译；翻译途中也可以追加，例如用户展开了往来引用。
   * 正文重新排版后会原样再提交一次，没有新内容时不重复翻译；用户主动停下的，等用户自己继续。
   */
  async function submit(messageId: number, { sources, isTruncated }: TranslationSources): Promise<void> {
    const session = sessions.get(messageId);
    if (!session) {
      return;
    }
    const hasNewSources = sources.some((source) => !session.sources.has(source));
    sources.forEach((source) => session.sources.add(source));
    session.isTruncated ||= isTruncated;
    if (session.phase === 'preparing' || (session.phase === 'completed' && hasNewSources)) {
      await run(messageId, session);
    }
  }

  /** 接着翻译停下或失败时剩下的部分 */
  async function resume(messageId: number): Promise<void> {
    const session = sessions.get(messageId);
    if (session && !isTranslationBusy(session)) {
      await run(messageId, session);
    }
  }

  function stop(messageId: number): void {
    controllers.get(messageId)?.abort();
  }

  /** 离开邮件时暂停 */
  function pause(messageId: number): void {
    const session = sessions.get(messageId);
    if (session && isTranslationBusy(session)) {
      stop(messageId);
      controllers.delete(messageId);
      session.phase = 'preparing';
    }
  }

  function discard(messageId: number): void {
    stop(messageId);
    sessions.delete(messageId);
  }

  return { preferredView, find, open, setView, submit, resume, stop, pause, discard };
});

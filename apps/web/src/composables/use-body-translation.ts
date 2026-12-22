import type { AiLanguage } from '@volant/shared/ai';
import { computed, onBeforeUnmount, watch, type ComputedRef } from 'vue';
import { useReaderStore } from '../stores/reader-store.ts';
import { type TranslationSession, useTranslationStore } from '../stores/translation-store.ts';
import { needsTranslation } from '../utils/language-detection.ts';
import { TranslationSurface } from '../utils/mail-translation/translation-surface.ts';
import { playOnce } from './use-motion.ts';

/** 显影：译文先以很淡的样子出现，墨色再从左到右扫过，长段落扫得久一些 */
const REVEAL = { baseMs: 300, perCharacterMs: 5, maxMs: 1_000, staggerMs: 70, maxStaggerMs: 560 } as const;
const REVEAL_MASK = {
  maskImage: 'linear-gradient(90deg, #000 44%, rgb(0 0 0 / 14%) 56%)',
  maskSize: '230% 100%',
} as const;
/** 正文文档里定义的链接色，深浅两种外观各有取值 */
const REVEAL_HIGHLIGHT = 'color-mix(in srgb, var(--link) 26%, transparent)';
const VIEW_FADE_MS = 220;
const NO_TRANSLATIONS: ReadonlyMap<string, string> = new Map();

function revealTranslation(target: HTMLElement, order: number): void {
  const duration = Math.min(REVEAL.baseMs + (target.textContent?.length ?? 0) * REVEAL.perCharacterMs, REVEAL.maxMs);
  void playOnce(
    target,
    [
      { ...REVEAL_MASK, maskPosition: '100% 0', backgroundColor: REVEAL_HIGHLIGHT },
      { ...REVEAL_MASK, maskPosition: '0% 0' },
    ],
    { duration, delay: Math.min(order * REVEAL.staggerMs, REVEAL.maxStaggerMs), easing: 'ease-out', fill: 'backwards' },
  );
}

interface BodyTranslation {
  session: ComputedRef<TranslationSession | null>;
  /** 正文文档就绪或重新排版之后调用 */
  attach: (frameDocument: Document) => void;
  /** 用户展开了往来引用，把里面的内容也译出来 */
  extend: (fold: Element) => void;
}

/** 把翻译结果画到正在阅读的正文上：取出段落提交翻译，译好一段显影一段，并随视图切换 */
export function useBodyTranslation(): BodyTranslation {
  const reader = useReaderStore();
  const translations = useTranslationStore();
  const session = computed(() => translations.find(reader.messageId));

  let frameDocument: Document | null = null;
  let surface: TranslationSurface | null = null;

  /** 主题也要翻译，排在最前面，让标题先变 */
  function listSubjectSources(language: AiLanguage): string[] {
    const subject = reader.summary?.subject.trim() ?? '';
    return needsTranslation(subject, language) ? [subject] : [];
  }

  function begin(): void {
    const { messageId } = reader;
    if (!frameDocument || !session.value || messageId === null) {
      return;
    }
    const { language, translations: finishedTranslations, view } = session.value;
    surface = new TranslationSurface(frameDocument, language);
    const { sources, isTruncated } = surface.collect();
    // 已经有的译文直接就位：正文因切换深浅色而重新排版时，不应再播放一遍
    surface.render(finishedTranslations, view);
    void translations.submit(messageId, { sources: [...listSubjectSources(language), ...sources], isTruncated });
  }

  function draw(): void {
    if (surface && session.value) {
      surface.render(session.value.translations, session.value.view).forEach(revealTranslation);
    }
  }

  function restoreOriginal(): void {
    surface?.render(NO_TRANSLATIONS, 'original');
    surface = null;
  }

  function attach(loadedDocument: Document): void {
    frameDocument = loadedDocument;
    surface = null;
    begin();
  }

  function extend(fold: Element): void {
    if (!surface || reader.messageId === null) {
      return;
    }
    void translations.submit(reader.messageId, surface.collect(fold));
    draw();
  }

  // 换到另一封信：原来的正文文档随组件一起销毁
  watch(
    () => reader.messageId,
    (_messageId, previousMessageId) => {
      if (previousMessageId !== null) {
        translations.pause(previousMessageId);
      }
      frameDocument = null;
      surface = null;
    },
    { flush: 'sync' },
  );
  // 开始翻译、换一种语言、或关闭翻译
  watch(session, () => {
    restoreOriginal();
    begin();
  });
  watch(() => session.value?.translations.size, draw);
  watch(
    () => session.value?.view,
    (view, previousView) => {
      draw();
      if (view && previousView) {
        void playOnce(frameDocument?.body, { opacity: [0.25, 1] }, { duration: VIEW_FADE_MS, easing: 'ease-out' });
      }
    },
  );
  onBeforeUnmount(() => {
    if (reader.messageId !== null) {
      translations.pause(reader.messageId);
    }
  });

  return { session, attach, extend };
}

import type { AiLanguage } from '@volant/shared/ai';
import { useAiStore } from '../stores/ai-store.ts';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { useReaderStore } from '../stores/reader-store.ts';
import { useSummaryStore } from '../stores/summary-store.ts';
import { useTranslationStore } from '../stores/translation-store.ts';

/** 总结与翻译正在阅读的邮件。工具栏、快捷键与命令面板共用；还没有连接 AI 服务时先引导连接 */
export function useAiActions() {
  const ai = useAiStore();
  const preferences = usePreferenceStore();
  const reader = useReaderStore();
  const summaries = useSummaryStore();
  const translations = useTranslationStore();

  function summarize({ isRefresh = false }: { isRefresh?: boolean } = {}): void {
    const { messageId } = reader;
    if (messageId !== null) {
      ai.runWithService(() => void summaries.summarize(messageId, { language: preferences.preferences.aiLanguage, isRefresh }));
    }
  }

  /** 再按一次收起 */
  function toggleSummary(): void {
    const { messageId } = reader;
    if (messageId !== null && summaries.find(messageId)) {
      summaries.dismiss(messageId);
    } else {
      summarize();
    }
  }

  function translate(language: AiLanguage = preferences.preferences.aiLanguage): void {
    const { messageId } = reader;
    if (messageId !== null) {
      ai.runWithService(() => translations.open(messageId, language));
    }
  }

  /** 翻译过的邮件，再按一次就在原文与译文之间切换 */
  function toggleTranslation(): void {
    const { messageId } = reader;
    const session = translations.find(messageId);
    if (messageId === null || !session) {
      translate();
      return;
    }
    translations.setView(messageId, session.view === 'original' ? translations.preferredView : 'original');
  }

  return { summarize, toggleSummary, translate, toggleTranslation };
}

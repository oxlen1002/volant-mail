<script setup lang="ts">
import type { MessageDetailDto, MessageSummaryDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { useAiActions } from '../../composables/use-ai-actions.ts';
import { useAiStore } from '../../stores/ai-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { useSummaryStore } from '../../stores/summary-store.ts';
import { useTranslationStore } from '../../stores/translation-store.ts';
import { isLikelyForeign } from '../../utils/language-detection.ts';
import BaseIcon from '../base/BaseIcon.vue';

/** 工具栏上的总结与翻译。信很长、往来很多或是外文时，对应的按钮会主动亮起来 */
const LONG_BODY_LENGTH = 1_200;
const LONG_CONVERSATION_COUNT = 3;

const { message, detail, conversationCount } = defineProps<{
  message: MessageSummaryDto;
  detail: MessageDetailDto | null;
  conversationCount: number;
}>();

const ai = useAiStore();
const preferences = usePreferenceStore();
const summaries = useSummaryStore();
const translations = useTranslationStore();
const { toggleSummary, toggleTranslation } = useAiActions();

const summary = computed(() => summaries.find(message.id));
const translation = computed(() => translations.find(message.id));
const isTranslationShown = computed(() => translation.value !== null && translation.value.view !== 'original');

/** 没有连接 AI 服务时不主动提示，免得一直亮着打扰 */
const isSummarySuggested = computed(() => {
  const isLong = (detail?.bodyText?.length ?? 0) >= LONG_BODY_LENGTH || conversationCount >= LONG_CONVERSATION_COUNT;
  return ai.activeConnection !== null && summary.value === null && isLong;
});
const isTranslationSuggested = computed(
  () => ai.activeConnection !== null && translation.value === null && isLikelyForeign(`${message.subject} ${message.snippet}`, preferences.preferences.aiLanguage),
);
</script>

<template>
  <div class="ai-actions" role="group" aria-label="AI 助手">
    <button
      v-tooltip="{ text: summary ? '收起总结' : '用 AI 总结这封邮件', shortcut: 'M' }"
      class="action"
      :class="{ 'is-suggested': isSummarySuggested, 'is-open': summary }"
      type="button"
      :aria-pressed="summary !== null"
      @click="toggleSummary"
    >
      <BaseIcon name="sparkle" :size="17" /><span class="label">总结</span>
    </button>
    <button
      v-tooltip="{ text: isTranslationShown ? '看原文' : '用 AI 翻译这封邮件', shortcut: 'T' }"
      class="action"
      :class="{ 'is-suggested': isTranslationSuggested, 'is-open': isTranslationShown }"
      type="button"
      :aria-pressed="isTranslationShown"
      @click="toggleTranslation"
    >
      <BaseIcon name="translate" :size="17" /><span class="label">翻译</span>
    </button>
  </div>
</template>

<style scoped>
.ai-actions {
  display: flex;
  gap: 4px;
  margin: 0 12px;
}

.action {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px;
  color: var(--accent);
  font-weight: 650;
  isolation: isolate;
  transition: color var(--duration-normal);
}

.action::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: var(--radius-small);
  background: var(--accent-wash);
  box-shadow: inset 0 0 0 1.5px transparent;
  content: '';
  transform: skewX(var(--slant));
  transition:
    background-color var(--duration-normal),
    box-shadow var(--duration-normal),
    transform var(--duration-spring) var(--ease-spring);
}

.action:hover::before {
  background: color-mix(in oklab, var(--accent) 24%, var(--surface-paper));
  transform: skewX(var(--slant)) scale(1.03, 1.07);
}

.action:active::before {
  transform: skewX(var(--slant)) scale(0.95);
}

.action:focus-visible {
  box-shadow: none;
}

.action:focus-visible::before {
  box-shadow: var(--focus-ring);
}

.is-suggested {
  color: var(--text-on-accent);
}

.is-suggested::before {
  background: var(--accent);
}

.is-suggested:hover::before {
  background: var(--accent-strong);
}

.is-open::before {
  box-shadow: inset 0 0 0 1.5px var(--accent);
}

.action .icon {
  transition: rotate var(--duration-spring) var(--ease-spring), scale var(--duration-spring) var(--ease-spring);
}

.action:hover .icon {
  rotate: -14deg;
  scale: 1.16;
}

@container reader (max-width: 540px) {
  .ai-actions {
    margin: 0 6px;
  }

  .action {
    padding: 0 9px;
  }

  .label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
</style>

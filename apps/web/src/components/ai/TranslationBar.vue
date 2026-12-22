<script setup lang="ts">
import { AI_LANGUAGE_NAMES, AI_LANGUAGES } from '@volant/shared/ai';
import { computed } from 'vue';
import { useAiActions } from '../../composables/use-ai-actions.ts';
import { isTranslationBusy, listMissingSources, type TranslationSession, useTranslationStore } from '../../stores/translation-store.ts';
import type { TranslationView } from '../../utils/mail-translation/translation-surface.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import BaseSegmentedControl from '../base/BaseSegmentedControl.vue';
import FlightRoute from '../motion/FlightRoute.vue';
import AiFailureNotice from './AiFailureNotice.vue';

/** 译文工具条：贴在正文上方，往下读时一直跟着，随时可以对照原文 */
const VIEW_OPTIONS: ReadonlyArray<{ value: TranslationView; label: string }> = [
  { value: 'translated', label: '译文' },
  { value: 'bilingual', label: '对照' },
  { value: 'original', label: '原文' },
];

const { messageId, session } = defineProps<{ messageId: number; session: TranslationSession }>();

const translations = useTranslationStore();
const { translate } = useAiActions();

const view = computed({
  get: () => session.view,
  set: (selectedView: TranslationView) => translations.setView(messageId, selectedView),
});
const languageLabel = computed(() => AI_LANGUAGE_NAMES[session.language].label);
const isBusy = computed(() => isTranslationBusy(session));
/** 第一段译文到达之前还说不准进度 */
const progress = computed(() => (session.translations.size > 0 ? session.translations.size / session.sources.size : null));
const missingCount = computed(() => listMissingSources(session).length);

const statusText = computed(() => {
  if (isBusy.value) {
    return `正在译成${languageLabel.value}`;
  }
  if (session.phase === 'stopped') {
    return `已停止，还有 ${missingCount.value} 段没有译`;
  }
  if (session.sources.size === 0) {
    return `没有需要译成${languageLabel.value}的文字`;
  }
  if (missingCount.value > 0) {
    return `有 ${missingCount.value} 段没能译出，保留了原文`;
  }
  return session.isTruncated ? '内容太长，只译了前面的部分' : '由 AI 翻译，请以原文为准';
});
const isResumable = computed(() => !isBusy.value && session.phase !== 'failed' && missingCount.value > 0);
</script>

<template>
  <section class="translation-bar" aria-label="翻译" :aria-busy="isBusy">
    <div class="controls">
      <BaseSegmentedControl v-model="view" label="显示方式" :options="VIEW_OPTIONS" is-plain />
      <BaseMenu label="译成哪种语言">
        <template #trigger="{ toggle, isOpen }">
          <button v-tooltip="{ text: '换一种语言' }" class="language" type="button" aria-haspopup="menu" :aria-expanded="isOpen" @click="toggle">
            <BaseIcon name="translate" :size="16" /><span class="truncate">{{ languageLabel }}</span><BaseIcon name="caret-down" :size="11" />
          </button>
        </template>
        <BaseMenuItem v-for="language in AI_LANGUAGES" :key="language" :is-checked="language === session.language" @click="translate(language)">{{ AI_LANGUAGE_NAMES[language].label }}</BaseMenuItem>
      </BaseMenu>
      <FlightRoute v-if="isBusy" class="route" :progress="progress" :label="statusText" />
      <p v-else-if="session.phase !== 'failed'" class="status">{{ statusText }}</p>
      <span v-else class="route" />
      <BaseIconButton v-if="isBusy" icon="stop-fill" label="停止翻译" :size="28" :icon-size="15" @click="translations.stop(messageId)" />
      <BaseButton v-if="isResumable" size="small" @click="translations.resume(messageId)">{{ session.phase === 'stopped' ? '继续' : '再试一次' }}</BaseButton>
      <BaseIconButton icon="x" label="关闭翻译" :size="28" :icon-size="16" @click="translations.discard(messageId)" />
    </div>
    <AiFailureNotice v-if="session.failure" class="failure" :failure="session.failure" @retry="translations.resume(messageId)" />
    <p class="visually-hidden" role="status">{{ statusText }}</p>
  </section>
</template>

<style scoped>
.translation-bar {
  overflow: hidden;
  border-radius: var(--radius-medium);
  background: var(--surface-raised);
  box-shadow: 0 0 0 1px var(--line-soft), var(--shadow-paper);
}

.controls {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 46px;
  padding: 0 9px 0 13px;
}

.language {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  margin-left: 6px;
  padding: 0 8px;
  border-radius: var(--radius-small);
  color: var(--text-secondary);
  font-size: 13px;
  white-space: nowrap;
}

.language:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.route {
  --route-surface: var(--surface-raised);

  flex: 1;
  margin: 0 8px;
}

.status {
  flex: 1;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 12.5px;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.failure {
  padding: 4px 12px 12px 18px;
}

@container reader (max-width: 520px) {
  .language .truncate {
    display: none;
  }

  .controls {
    padding-left: 9px;
  }
}
</style>

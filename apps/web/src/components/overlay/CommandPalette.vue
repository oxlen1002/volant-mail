<script setup lang="ts">
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { isAbortError } from '../../api/http-client.ts';
import { messageApi } from '../../api/message-api.ts';
import { useCommands, type Command } from '../../composables/use-commands.ts';
import { useGlidingIndicator } from '../../composables/use-gliding-indicator.ts';
import { useMessageNavigation } from '../../composables/use-message-navigation.ts';
import { useNow } from '../../composables/use-now.ts';
import type { IconName } from '../../constants/icons.ts';
import { formatListTime } from '../../utils/date-format.ts';
import { getShortName } from '../../utils/mail-address.ts';
import { createDebouncer } from '../../utils/schedule.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseScrollArea from '../base/BaseScrollArea.vue';

const emit = defineEmits<{ close: [] }>();

const MESSAGE_SEARCH_DELAY_MS = 160;
const MAX_MESSAGES = 6;
const MAX_COMMANDS_PER_GROUP = 8;

interface PaletteEntry {
  id: string;
  icon: IconName;
  label: string;
  description?: string;
  hint: string;
  run: () => void;
}
interface PaletteGroup {
  title: string;
  entries: PaletteEntry[];
}

const now = useNow();
const showMessage = useMessageNavigation();
const { actions, places } = useCommands();

const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const results = useTemplateRef<HTMLElement>('results');
const keyword = ref('');
const activeIndex = ref(0);
const messages = shallowRef<MessageSummaryDto[]>([]);
let searchController: AbortController | null = null;

const words = computed(() => keyword.value.trim().toLowerCase().split(/\s+/).filter(Boolean));

function selectCommands(commands: readonly Command[]): PaletteEntry[] {
  return commands
    .filter(({ label, keywords, hint = '' }) => {
      const searchText = `${label} ${keywords} ${hint}`.toLowerCase();
      return words.value.every((word) => searchText.includes(word));
    })
    .slice(0, MAX_COMMANDS_PER_GROUP)
    .map(({ id, icon, label, hint = '', run }) => ({ id, icon, label, hint, run }));
}

const groups = computed<PaletteGroup[]>(() =>
  [
    { title: '操作', entries: selectCommands(actions.value) },
    { title: '前往', entries: selectCommands(places.value) },
    {
      title: '邮件',
      entries: messages.value.map((message) => ({
        id: `message-${message.id}`,
        icon: message.isRead ? ('envelope-open' as const) : ('envelope-simple' as const),
        label: message.subject || '（无主题）',
        description: message.from ? getShortName(message.from) : '',
        hint: formatListTime(message.receivedAt, now.value),
        run: () => void showMessage(message),
      })),
    },
  ].filter(({ entries }) => entries.length > 0),
);
const entries = computed(() => groups.value.flatMap((group) => group.entries));
const indicator = useGlidingIndicator({ container: results, selector: '[aria-selected="true"]', sources: [activeIndex, entries] });

async function searchMessages(): Promise<void> {
  searchController?.abort();
  const search = keyword.value.trim();
  if (!search) {
    messages.value = [];
    return;
  }
  const controller = new AbortController();
  searchController = controller;
  try {
    const { items } = await messageApi.list({ scope: 'all-mail', search, limit: MAX_MESSAGES }, controller.signal);
    messages.value = items;
  } catch (error) {
    if (!isAbortError(error)) {
      messages.value = [];
    }
  }
}

const debouncer = createDebouncer(MESSAGE_SEARCH_DELAY_MS, () => void searchMessages());

function handleInput(event: Event): void {
  keyword.value = (event.target as HTMLInputElement).value;
  activeIndex.value = 0;
  debouncer.trigger();
}

async function moveActive(step: 1 | -1): Promise<void> {
  const count = entries.value.length;
  if (count > 0) {
    activeIndex.value = (activeIndex.value + step + count) % count;
    await nextTick();
    results.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }
}

function run(entry: PaletteEntry | undefined): void {
  if (entry) {
    emit('close');
    entry.run();
  }
}

function handleEnter(event: KeyboardEvent): void {
  // 中文输入法用回车确认候选词，不能当作执行
  if (!event.isComposing) {
    run(entries.value[activeIndex.value]);
  }
}

watch(entries, (nextEntries) => {
  activeIndex.value = Math.min(activeIndex.value, Math.max(0, nextEntries.length - 1));
});
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => {
  debouncer.cancel();
  searchController?.abort();
});
</script>

<template>
  <dialog ref="dialog" class="palette" aria-label="命令面板" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="content">
      <label class="entry">
        <BaseIcon name="magnifying-glass" :size="19" />
        <input
          :value="keyword"
          type="text"
          placeholder="搜索邮件、前往文件夹或执行操作"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          :aria-activedescendant="entries[activeIndex]?.id"
          autofocus
          spellcheck="false"
          autocomplete="off"
          maxlength="200"
          @input="handleInput"
          @keydown.down.prevent="moveActive(1)"
          @keydown.up.prevent="moveActive(-1)"
          @keydown.enter="handleEnter"
        />
      </label>
      <BaseScrollArea class="results">
        <div id="palette-results" ref="results" class="result-list" role="listbox">
          <span
            class="indicator"
            :class="{ 'is-ready': indicator.isReady, 'is-visible': indicator.isVisible }"
            :style="{ width: `${indicator.width}px`, height: `${indicator.height}px`, transform: `translate(${indicator.left}px, ${indicator.top}px)` }"
            aria-hidden="true"
          />
          <section v-for="group in groups" :key="group.title">
            <h2>{{ group.title }}</h2>
            <button
              v-for="entry in group.entries"
              :id="entry.id"
              :key="entry.id"
              class="result"
              type="button"
              role="option"
              tabindex="-1"
              :aria-selected="entry === entries[activeIndex]"
              @pointermove="activeIndex = entries.indexOf(entry)"
              @click="run(entry)"
            >
              <BaseIcon :name="entry.icon" :size="17" />
              <span class="label truncate">{{ entry.label }}<small v-if="entry.description">{{ entry.description }}</small></span>
              <span class="hint truncate">{{ entry.hint }}</span>
            </button>
          </section>
          <p v-if="entries.length === 0" class="empty">没有找到“{{ keyword.trim() }}”</p>
        </div>
      </BaseScrollArea>
    </div>
  </dialog>
</template>

<style scoped>
.palette {
  width: min(620px, calc(100vw - 32px));
  margin-top: 12vh;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--surface-raised);
  box-shadow: var(--shadow-overlay);
  color: var(--text-primary);
  animation: palette-appear var(--duration-slow) var(--ease-glide);
}

.palette::backdrop {
  background: light-dark(rgb(11 18 48 / 36%), rgb(0 0 0 / 54%));
}

.entry {
  display: flex;
  align-items: center;
  gap: 11px;
  height: 62px;
  padding: 0 20px;
  border-bottom: 1px solid var(--line-soft);
  color: var(--text-tertiary);
}

input {
  flex: 1;
  height: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-primary);
  font-size: 18px;
  font-weight: 560;
}

input:focus-visible {
  box-shadow: none;
}

input::placeholder {
  color: var(--text-tertiary);
}

.results {
  max-height: min(430px, 60vh);
}

.result-list {
  position: relative;
  padding: 6px;
}

/* 选中的底块随方向键或指针在各项之间滑动 */
.indicator {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: var(--radius-medium);
  background: var(--accent);
  opacity: 0;
  pointer-events: none;
}

.indicator.is-visible {
  opacity: 1;
}

.indicator.is-ready {
  transition: transform var(--duration-normal) var(--ease-out);
}

h2 {
  padding: 8px 12px 4px;
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 650;
}

.result {
  position: relative;
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border-radius: var(--radius-medium);
}

.result .icon {
  color: var(--text-tertiary);
}

.result[aria-selected='true'],
.result[aria-selected='true'] :is(.icon, .hint, small) {
  color: var(--text-on-accent);
}

.label {
  flex: 1;
}

.label small {
  margin-left: 9px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.hint {
  flex: none;
  max-width: 45%;
  color: var(--text-tertiary);
  font-size: 12.5px;
}

.empty {
  padding: 28px;
  color: var(--text-secondary);
  text-align: center;
}

@keyframes palette-appear {
  from {
    opacity: 0;
    transform: translateY(-36px) scale(0.95);
  }
}
</style>

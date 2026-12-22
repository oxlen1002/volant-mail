<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import { useMailboxStore } from '../../stores/mailbox-store.ts';
import { createDebouncer } from '../../utils/schedule.ts';
import BaseIcon from '../base/BaseIcon.vue';

/** 输入时即时搜索本机邮件；中文输入法组词期间不触发 */
const INPUT_DELAY_MS = 220;

const SEARCH_EXAMPLES: ReadonlyArray<{ operator: string; description: string }> = [
  { operator: 'from:', description: '发件人' },
  { operator: 'subject:', description: '主题' },
  { operator: 'has:attachment', description: '有附件' },
  { operator: 'is:unread', description: '未读' },
];

const mailbox = useMailboxStore();
const input = useTemplateRef<HTMLInputElement>('input');
const text = ref(mailbox.search);
const isFocused = ref(false);

const shouldShowExamples = computed(() => isFocused.value && text.value === '');
const debouncer = createDebouncer(INPUT_DELAY_MS, () => void mailbox.setSearch(text.value));

function handleInput(event: Event): void {
  text.value = (event.target as HTMLInputElement).value;
  if (!(event as InputEvent).isComposing) {
    debouncer.trigger();
  }
}

function clear(): void {
  text.value = '';
  debouncer.trigger();
  debouncer.flush();
}

function handleEscape(): void {
  if (text.value) {
    clear();
  } else {
    input.value?.blur();
  }
}

async function appendOperator(operator: string): Promise<void> {
  text.value = operator;
  await nextTick();
  input.value?.focus();
  if (!operator.endsWith(':')) {
    debouncer.trigger();
  }
}

function focus(): void {
  input.value?.focus();
  input.value?.select();
}

// 切换视图时搜索条件会被清空，输入框需要同步
watch(
  () => mailbox.search,
  (search) => {
    if (search !== text.value && document.activeElement !== input.value) {
      text.value = search;
    }
  },
);
watch(() => mailbox.view, () => (text.value = mailbox.search));
onBeforeUnmount(debouncer.cancel);

defineExpose({ focus });
</script>

<template>
  <div class="search" role="search">
    <div class="field">
      <BaseIcon name="magnifying-glass" :size="16" />
      <input
        ref="input"
        :value="text"
        type="text"
        placeholder="搜索邮件"
        aria-label="搜索邮件"
        spellcheck="false"
        autocomplete="off"
        maxlength="200"
        @input="handleInput"
        @compositionend="debouncer.trigger()"
        @keydown.enter="debouncer.flush()"
        @keydown.esc.stop="handleEscape"
        @focus="isFocused = true"
        @blur="isFocused = false"
      />
      <button v-if="text" type="button" aria-label="清除搜索" @click="clear"><BaseIcon name="x" :size="14" /></button>
      <kbd v-else-if="!isFocused" aria-hidden="true">/</kbd>
    </div>
    <div v-if="shouldShowExamples" class="examples">
      <button v-for="example in SEARCH_EXAMPLES" :key="example.operator" type="button" @mousedown.prevent="appendOperator(example.operator)">
        <code>{{ example.operator }}</code> {{ example.description }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.search {
  position: relative;
}

.field {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 10px 0 13px;
  border: 2px solid transparent;
  border-radius: 12px;
  background: var(--surface-field);
  color: var(--text-tertiary);
  transition:
    border-color var(--duration-normal),
    box-shadow var(--duration-normal);
}

.field .icon {
  transition: rotate var(--duration-spring) var(--ease-spring);
}

/* 放大镜探过头来 */
.field:focus-within .icon {
  rotate: -18deg;
  color: var(--accent);
}

.field:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 16%, transparent);
}

input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text-primary);
}

input:focus-visible {
  box-shadow: none;
}

input::placeholder {
  color: var(--text-tertiary);
}

.field button {
  display: grid;
  width: 22px;
  height: 22px;
  place-items: center;
  border-radius: 50%;
}

.field button:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

kbd {
  width: 19px;
  height: 19px;
  border: 1px solid var(--line);
  border-radius: 5px;
  font: 11px/17px var(--font-ui);
  text-align: center;
}

.examples {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  left: 0;
  z-index: 5;
  display: grid;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-overlay);
}

.examples button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 30px;
  padding: 0 9px;
  border-radius: 7px;
  color: var(--text-secondary);
  font-size: 13px;
}

.examples button:hover {
  background: var(--surface-hover);
}

.examples code {
  color: var(--accent);
  font: 12.5px var(--font-code);
}
</style>

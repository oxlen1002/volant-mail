<script setup lang="ts">
import { useId } from 'vue';

defineOptions({ inheritAttrs: false });

const text = defineModel<string>({ required: true });
const { type = 'text' } = defineProps<{
  label: string;
  type?: 'text' | 'email' | 'password' | 'url' | 'number';
  hint?: string | undefined;
  error?: string | null;
  /** 信封上的横线样式；默认是带边框的表单样式 */
  isLined?: boolean;
  /** 旁边已经有可见的文字标签时，自身的标签只留给读屏软件 */
  isLabelHidden?: boolean;
}>();

const fieldId = useId();
</script>

<template>
  <div class="field" :class="{ 'is-lined': isLined, 'has-error': error }">
    <label :for="fieldId" :class="{ 'visually-hidden': isLabelHidden }">{{ label }}</label>
    <div class="control">
      <input
        :id="fieldId"
        v-model="text"
        :type="type"
        :aria-invalid="error ? true : undefined"
        :aria-describedby="error || hint ? `${fieldId}-message` : undefined"
        spellcheck="false"
        v-bind="$attrs"
      />
      <slot name="trailing" />
    </div>
    <p v-if="error || hint" :id="`${fieldId}-message`" class="message">{{ error || hint }}</p>
  </div>
</template>

<style scoped>
.field {
  display: grid;
  /* 输入框自带约 20 个字符的固有宽度，不限定列宽会撑破端口这样的窄栏 */
  grid-template-columns: minmax(0, 1fr);
  gap: 5px;
  min-width: 0;
}

label {
  color: var(--text-secondary);
  font-size: 13px;
}

.control {
  display: flex;
  align-items: center;
  height: 36px;
  padding: 0 4px 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-medium);
  background: var(--surface-paper);
  transition: border-color var(--duration-quick);
}

.control:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
}

input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: none;
}

input:focus-visible {
  box-shadow: none;
}

input::placeholder {
  color: color-mix(in srgb, var(--text-tertiary) 75%, transparent);
}

.message {
  color: var(--text-tertiary);
  font-size: 12px;
}

.is-lined {
  grid-template-columns: var(--field-label-width, 76px) minmax(0, 1fr);
  align-items: end;
  column-gap: 12px;
}

.is-lined label {
  padding-bottom: 7px;
}

.is-lined .control {
  height: 38px;
  padding: 0 2px;
  border-width: 0 0 1px;
  border-color: color-mix(in srgb, var(--text-tertiary) 55%, transparent);
  border-radius: 0;
  background: none;
}

.is-lined .control:focus-within {
  border-color: var(--accent);
  box-shadow: 0 1px 0 var(--accent);
}

.is-lined input {
  font-size: 16px;
}

.is-lined .message {
  grid-column: 2;
}

.has-error .control {
  border-color: var(--danger);
}

.has-error .message {
  color: var(--danger);
}
</style>

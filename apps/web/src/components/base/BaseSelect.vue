<script setup lang="ts" generic="TValue extends string | number">
import BaseIcon from './BaseIcon.vue';

const selectedValue = defineModel<TValue>({ required: true });
const { options } = defineProps<{
  options: ReadonlyArray<{ value: TValue; label: string }>;
  label: string;
  disabled?: boolean;
}>();

/** 原生 select 的值总是字符串，按序号取回原始类型 */
function selectByIndex(event: Event): void {
  const option = options[(event.target as HTMLSelectElement).selectedIndex];
  if (option) {
    selectedValue.value = option.value;
  }
}
</script>

<template>
  <span class="select">
    <select :value="selectedValue" :aria-label="label" :disabled="disabled" @change="selectByIndex">
      <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
    <BaseIcon class="caret" name="caret-down" :size="13" />
  </span>
</template>

<style scoped>
.select {
  position: relative;
  display: inline-flex;
  align-items: center;
}

select {
  height: 34px;
  min-width: 120px;
  padding: 0 30px 0 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-medium);
  background: var(--surface-paper);
  appearance: none;
  cursor: pointer;
}

select:hover:not(:disabled) {
  border-color: var(--text-tertiary);
}

select:disabled {
  opacity: 0.55;
}

option {
  background: var(--surface-raised);
  color: var(--text-primary);
}

.caret {
  position: absolute;
  right: 11px;
  color: var(--text-tertiary);
  pointer-events: none;
}
</style>

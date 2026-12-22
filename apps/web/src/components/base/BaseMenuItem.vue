<script setup lang="ts">
import type { IconName } from '../../constants/icons.ts';
import BaseIcon from './BaseIcon.vue';

defineProps<{
  icon?: IconName;
  shortcut?: string;
  isDanger?: boolean;
  /** 传入时作为可勾选项显示 */
  isChecked?: boolean | undefined;
  disabled?: boolean;
}>();
</script>

<template>
  <button
    class="item"
    :class="{ 'is-danger': isDanger }"
    type="button"
    :role="isChecked === undefined ? 'menuitem' : 'menuitemcheckbox'"
    :aria-checked="isChecked"
    :disabled="disabled"
  >
    <slot name="leading"><BaseIcon v-if="icon" :name="icon" :size="17" /></slot>
    <span class="label truncate"><slot /></span>
    <kbd v-if="shortcut">{{ shortcut }}</kbd>
    <BaseIcon v-if="isChecked" name="check" :size="13" />
  </button>
</template>

<style scoped>
.item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 32px;
  padding: 0 9px;
  border-radius: 7px;
  font-size: 13.5px;
}

.item :deep(.icon) {
  color: var(--text-tertiary);
}

.item:hover:not(:disabled),
.item:focus-visible {
  background: var(--surface-hover);
  box-shadow: none;
}

.item:disabled {
  opacity: 0.45;
}

.label {
  flex: 1;
}

kbd {
  color: var(--text-tertiary);
  font: 12px var(--font-ui);
}

.is-danger,
.is-danger :deep(.icon) {
  color: var(--danger);
}
</style>

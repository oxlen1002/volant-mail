<script setup lang="ts">
import type { IconName } from '../../constants/icons.ts';
import BaseIcon from './BaseIcon.vue';
import BaseSpinner from './BaseSpinner.vue';

const {
  size = 32,
  iconSize = 18,
  isActive = false,
  isLoading = false,
  disabled = false,
} = defineProps<{
  icon: IconName;
  /** 同时用作无障碍名称与悬停提示 */
  label: string;
  /** 提示里展示的快捷键 */
  shortcut?: string;
  size?: number;
  iconSize?: number;
  isActive?: boolean;
  isLoading?: boolean;
  disabled?: boolean;
}>();
</script>

<template>
  <button
    v-tooltip="{ text: label, shortcut }"
    class="icon-button"
    :class="{ 'is-active': isActive }"
    type="button"
    :aria-label="label"
    :aria-pressed="isActive || undefined"
    :disabled="disabled || isLoading"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <BaseSpinner v-if="isLoading" :size="14" />
    <BaseIcon v-else :name="icon" :size="iconSize" />
  </button>
</template>

<style scoped>
.icon-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-medium);
  color: var(--text-secondary);
  transition:
    background-color var(--duration-quick),
    color var(--duration-quick);
}

.icon-button:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.icon-button:active:not(:disabled) {
  background: var(--surface-pressed);
}

.icon-button .icon {
  transition: scale var(--duration-spring) var(--ease-spring);
}

.icon-button:hover:not(:disabled) .icon {
  scale: 1.14;
}

.icon-button:active:not(:disabled) .icon {
  scale: 0.86;
}

.icon-button:disabled {
  opacity: 0.4;
}

.is-active {
  background: var(--accent-wash);
  color: var(--accent);
}
</style>

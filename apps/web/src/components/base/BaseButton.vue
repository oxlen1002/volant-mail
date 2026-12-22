<script setup lang="ts">
import type { IconName } from '../../constants/icons.ts';
import BaseIcon from './BaseIcon.vue';
import BaseSpinner from './BaseSpinner.vue';

const {
  variant = 'secondary',
  size = 'medium',
  type = 'button',
  isLoading = false,
  disabled = false,
} = defineProps<{
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  size?: 'small' | 'medium' | 'large';
  type?: 'button' | 'submit';
  icon?: IconName;
  isLoading?: boolean;
  disabled?: boolean;
}>();
</script>

<template>
  <button class="button" :class="[`is-${variant}`, `is-${size}`]" :type="type" :disabled="disabled || isLoading">
    <BaseSpinner v-if="isLoading" :size="14" />
    <BaseIcon v-else-if="icon" :name="icon" :size="size === 'small' ? 15 : 17" />
    <span class="label"><slot /></span>
  </button>
</template>

<style scoped>
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 34px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: var(--radius-medium);
  font-weight: 560;
  white-space: nowrap;
  transition:
    background-color var(--duration-quick),
    border-color var(--duration-quick),
    color var(--duration-quick),
    transform var(--duration-quick) var(--ease-out);
}

.button .icon {
  transition: rotate var(--duration-spring) var(--ease-spring), scale var(--duration-spring) var(--ease-spring);
}

.button:hover:not(:disabled) .icon {
  rotate: -10deg;
  scale: 1.12;
}

.button:active:not(:disabled) {
  transform: scale(0.96);
}

.button:disabled {
  opacity: 0.55;
}

.is-small {
  height: 28px;
  padding: 0 10px;
  gap: 5px;
  font-size: 13px;
}

.is-large {
  height: 42px;
  padding: 0 20px;
  font-size: 15px;
}

.is-primary {
  background: var(--accent);
  color: var(--text-on-accent);
}

.is-primary:hover:not(:disabled) {
  background: var(--accent-strong);
}

.is-secondary {
  border-color: var(--line);
  background: var(--surface-paper);
}

.is-secondary:hover:not(:disabled) {
  border-color: var(--text-tertiary);
}

.is-quiet {
  color: var(--text-secondary);
}

.is-quiet:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.is-danger {
  border-color: transparent;
  background: var(--danger);
  color: light-dark(#ffffff, #0b1230);
}

.is-danger:hover:not(:disabled) {
  filter: brightness(1.08);
}
</style>

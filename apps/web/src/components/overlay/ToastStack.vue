<script setup lang="ts">
import { useComposerStore } from '../../stores/composer-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import ToastItem from './ToastItem.vue';

const composer = useComposerStore();
const toastStore = useToastStore();
</script>

<template>
  <TransitionGroup tag="ol" name="toast" class="toasts" aria-live="polite" :data-composer="composer.isOpen ? composer.windowMode : null">
    <ToastItem v-for="toast in toastStore.toasts" :key="toast.id" :toast="toast" @dismiss="toastStore.dismiss(toast.id)" />
  </TransitionGroup>
</template>

<style scoped>
.toasts {
  position: fixed;
  bottom: 20px;
  left: 50%;
  z-index: 40;
  display: grid;
  gap: 8px;
  justify-items: center;
  pointer-events: none;
  transform: translateX(-50%);
}

/* 写信窗打开时让开它底部的操作栏，“寄出”始终可以点到 */
.toasts[data-composer] {
  bottom: 72px;
}

@media (min-width: 1120px) {
  .toasts[data-composer='minimized'] {
    bottom: 20px;
  }

  /* 写信窗停靠在右侧，左边有足够的空间 */
  .toasts[data-composer='docked'] {
    --toast-max-width: calc(100vw - 720px);

    bottom: 20px;
    left: 24px;
    justify-items: start;
    transform: none;
  }
}

.toast-enter-active,
.toast-move {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-spring) var(--ease-spring);
}

.toast-leave-active {
  transition:
    opacity 180ms ease-in,
    transform 180ms ease-in;
}

.toast-enter-from {
  opacity: 0;
  transform: translateY(46px) rotate(-1.6deg) scale(0.92);
}

.toast-leave-to {
  opacity: 0;
  transform: translateY(18px) scale(0.95);
}

.toast-leave-active {
  position: absolute;
}
</style>

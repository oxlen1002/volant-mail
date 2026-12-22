<script setup lang="ts">
import { ref, useId, useTemplateRef } from 'vue';

const { placement = 'bottom-start' } = defineProps<{
  label: string;
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end';
}>();
const emit = defineEmits<{ opened: [] }>();

const isOpen = ref(false);
const panel = useTemplateRef<HTMLElement>('panel');
/**
 * CSS 锚点定位：菜单位于顶层，不受父级滚动与裁剪影响，靠近边缘时由浏览器自动翻转。
 * Esc 由浏览器负责关闭菜单；菜单可能嵌在写信窗里，因此不让按键继续冒泡，以免连窗口一起关掉。
 */
const anchorName = `--menu-${useId().replace(/[^\w-]/g, '')}`;

function toggle(): void {
  panel.value?.togglePopover();
}

function close(): void {
  panel.value?.hidePopover();
}

function handleToggle(event: Event): void {
  isOpen.value = (event as ToggleEvent).newState === 'open';
  if (isOpen.value) {
    emit('opened');
    listItems()[0]?.focus({ preventScroll: true });
  }
}

/** 有些菜单项只在窄窗口里出现，焦点要跳过没有显示的 */
function listItems(): HTMLElement[] {
  const items = panel.value?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [];
  return [...items].filter((item) => item.checkVisibility());
}

function moveFocus(step: 1 | -1): void {
  const items = listItems();
  const currentIndex = items.indexOf(document.activeElement as HTMLElement);
  items[(currentIndex + step + items.length) % items.length]?.focus();
}

defineExpose({ close });
</script>

<template>
  <span class="anchor" :style="{ anchorName }">
    <slot name="trigger" :toggle="toggle" :is-open="isOpen" />
  </span>
  <div
    ref="panel"
    class="panel"
    :class="`is-${placement}`"
    popover="auto"
    role="menu"
    :aria-label="label"
    :style="{ positionAnchor: anchorName }"
    @toggle="handleToggle"
    @click="close"
    @keydown.esc.stop
    @keydown.down.prevent="moveFocus(1)"
    @keydown.up.prevent="moveFocus(-1)"
  >
    <slot />
  </div>
</template>

<style scoped>
.anchor {
  display: inline-flex;
}

.panel {
  position: fixed;
  inset: auto;
  min-width: 188px;
  max-width: 320px;
  max-height: min(420px, 80vh);
  margin: 5px 0;
  padding: 5px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-overlay);
  color: var(--text-primary);
  opacity: 0;
  transform: translateY(-6px) scale(0.94);
  transition:
    opacity var(--duration-quick),
    transform var(--duration-quick) ease-in,
    display var(--duration-quick) allow-discrete,
    overlay var(--duration-quick) allow-discrete;
  position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
}

.panel:popover-open {
  opacity: 1;
  transform: none;
  transition:
    opacity var(--duration-quick),
    transform var(--duration-slow) var(--ease-glide);
}

@starting-style {
  .panel:popover-open {
    opacity: 0;
    transform: translateY(-14px) scale(0.9);
  }
}

/* 各项依次滑入；不支持 sibling-index 的浏览器会同时出现 */
.panel:popover-open :slotted([role^='menuitem']) {
  animation: menu-item-enter var(--duration-normal) var(--ease-out) both;
  animation-delay: calc(sibling-index() * 16ms);
}

.is-bottom-start,
.is-top-start {
  transform-origin: 0 0;
}

.is-bottom-end,
.is-top-end {
  transform-origin: 100% 0;
}

.is-bottom-start {
  position-area: block-end span-inline-end;
}

.is-bottom-end {
  position-area: block-end span-inline-start;
}

.is-top-start {
  position-area: block-start span-inline-end;
}

.is-top-end {
  position-area: block-start span-inline-start;
}

@keyframes menu-item-enter {
  from {
    opacity: 0;
    transform: translateX(-10px);
  }
}
</style>

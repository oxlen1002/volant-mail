<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';

/**
 * 悬浮式滚动条。Windows 的原生滚动条会占用宽度，切断“选中邮件与信纸连成一体”的效果，
 * 因此隐藏原生样式，只在滚动或悬停时显示细条；滚动本身仍由浏览器完成。
 */
const emit = defineEmits<{ scroll: [element: HTMLElement] }>();

const MIN_THUMB_SIZE = 36;
const HIDE_DELAY_MS = 900;

const viewport = useTemplateRef<HTMLElement>('viewport');
const thumb = ref({ size: 0, offset: 0 });
const isScrolling = ref(false);
const isDragging = ref(false);
let hideTimer = 0;
let resizeObserver: ResizeObserver | null = null;
let mutationObserver: MutationObserver | null = null;

function measureThumb(): void {
  const element = viewport.value;
  if (!element) {
    return;
  }
  const { clientHeight, scrollHeight, scrollTop } = element;
  if (scrollHeight <= clientHeight + 1) {
    thumb.value = { size: 0, offset: 0 };
    return;
  }
  const size = Math.max(MIN_THUMB_SIZE, (clientHeight / scrollHeight) * clientHeight);
  const offset = (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - size);
  thumb.value = { size, offset };
}

function handleScroll(): void {
  measureThumb();
  isScrolling.value = true;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => (isScrolling.value = false), HIDE_DELAY_MS);
  if (viewport.value) {
    emit('scroll', viewport.value);
  }
}

function startDragging(event: PointerEvent): void {
  const element = viewport.value;
  if (!element) {
    return;
  }
  const handle = event.currentTarget as HTMLElement;
  const startY = event.clientY;
  const startScrollTop = element.scrollTop;
  const scrollRatio = (element.scrollHeight - element.clientHeight) / (element.clientHeight - thumb.value.size);
  const drag = (moveEvent: PointerEvent): void => {
    element.scrollTop = startScrollTop + (moveEvent.clientY - startY) * scrollRatio;
  };
  handle.setPointerCapture(event.pointerId);
  handle.addEventListener('pointermove', drag);
  handle.addEventListener(
    'lostpointercapture',
    () => {
      handle.removeEventListener('pointermove', drag);
      isDragging.value = false;
    },
    { once: true },
  );
  isDragging.value = true;
}

onMounted(() => {
  const element = viewport.value;
  if (!element) {
    return;
  }
  resizeObserver = new ResizeObserver(measureThumb);
  resizeObserver.observe(element);
  // 内容增减不会触发容器的尺寸变化，需要同时观察子元素
  const observeChildren = (): void => {
    for (const child of element.children) {
      resizeObserver?.observe(child);
    }
    measureThumb();
  };
  observeChildren();
  mutationObserver = new MutationObserver(observeChildren);
  mutationObserver.observe(element, { childList: true });
});

onBeforeUnmount(() => {
  clearTimeout(hideTimer);
  resizeObserver?.disconnect();
  mutationObserver?.disconnect();
});

defineExpose({ viewport });
</script>

<template>
  <div class="scroll-area">
    <div ref="viewport" class="viewport" @scroll.passive="handleScroll"><slot /></div>
    <div
      v-show="thumb.size > 0"
      class="thumb"
      :class="{ 'is-visible': isScrolling || isDragging }"
      :style="{ height: `${thumb.size}px`, transform: `translateY(${thumb.offset}px)` }"
      @pointerdown.prevent="startDragging"
    />
  </div>
</template>

<style scoped>
.scroll-area {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.viewport {
  flex: 1;
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-width: none;
}

.thumb {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 2;
  width: 12px;
  opacity: 0;
  transition: opacity var(--duration-normal);
  touch-action: none;
}

.thumb::after {
  position: absolute;
  inset: 3px 3px 3px 4px;
  border-radius: 3px;
  background: var(--scroll-thumb);
  content: '';
}

.scroll-area:hover > .thumb,
.thumb.is-visible {
  opacity: 1;
}

.thumb:hover::after,
.thumb.is-visible:active::after {
  background: var(--scroll-thumb-active);
}
</style>

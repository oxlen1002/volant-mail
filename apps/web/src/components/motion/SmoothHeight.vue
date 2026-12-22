<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';

/** 内容增减时高度平滑地跟上，后面的内容随之滑动，而不是突然跳开 */
const { isInitiallyOpen = false } = defineProps<{
  /** 首次出现时默认从零展开；外层已经有出场动画时直接以完整高度开始 */
  isInitiallyOpen?: boolean;
}>();

const content = useTemplateRef<HTMLElement>('content');
const height = ref(isInitiallyOpen ? 'auto' : '0');
let observer: ResizeObserver | null = null;

onMounted(() => {
  observer = new ResizeObserver(() => (height.value = `${content.value?.offsetHeight ?? 0}px`));
  if (content.value) {
    observer.observe(content.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div class="smooth-height" :style="{ height }">
    <div ref="content"><slot /></div>
  </div>
</template>

<style scoped>
.smooth-height {
  overflow: clip;
  transition: height var(--smooth-height-duration, var(--duration-slow)) var(--ease-out);
}
</style>

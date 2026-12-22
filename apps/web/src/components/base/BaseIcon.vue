<script setup lang="ts">
import { ICONS, type IconName } from '../../constants/icons.ts';

const { size = 18 } = defineProps<{ name: IconName; size?: number }>();
</script>

<template>
  <!-- 图标来自构建时内联的图标包，不含任何外部输入 -->
  <span class="icon" aria-hidden="true" :style="{ width: `${size}px`, height: `${size}px` }" v-html="ICONS[name]" />
</template>

<style scoped>
.icon {
  display: inline-flex;
  flex: none;
}

.icon :deep(svg) {
  width: 100%;
  height: 100%;
}
</style>

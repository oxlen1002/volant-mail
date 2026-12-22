<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';

/** 品牌字标：前一个词加粗前倾，倾角与机身的斜切一致；后一个词收细，两者读作一个整体 */
const { size = 20 } = defineProps<{ size?: number }>();
const [leadingWord, trailingWord] = PRODUCT_NAME.split(' ');
</script>

<template>
  <span class="brand-wordmark" :style="{ fontSize: `${size}px` }"><strong>{{ leadingWord }}</strong> <span>{{ trailingWord }}</span></span>
</template>

<style scoped>
.brand-wordmark {
  font-family: var(--font-display);
  font-weight: 400;
  line-height: 1;
  white-space: nowrap;
}

strong {
  font-style: oblique 14deg;
  font-weight: 900;
}
</style>

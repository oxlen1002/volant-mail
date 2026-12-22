<script setup lang="ts">
const { size = 32, variant = 'tile' } = defineProps<{
  size?: number;
  /** tile：带底色的完整标志；glyph：直接画在涂装上，机翼取饰带的颜色 */
  variant?: 'tile' | 'glyph';
}>();
</script>

<template>
  <!-- 一枚信封，封口折成 V 形的机翼：V 取自 Volant，也是正在起飞的信 -->
  <svg class="brand-mark" :class="`is-${variant}`" :viewBox="variant === 'tile' ? '0 0 64 64' : '6 8 55 46'" :width="variant === 'tile' ? size : (size * 55) / 46" :height="size" aria-hidden="true">
    <rect v-if="variant === 'tile'" width="64" height="64" rx="15" fill="#1534d1" />
    <path class="envelope" d="M8 27v19a6 6 0 0 0 6 6h34a6 6 0 0 0 6-6V26L31 47z" />
    <g class="wing">
      <path class="wing-body" d="M8 15.5h15.4L31 28 45 12.5h15L31 41.5z" />
      <path class="wing-tip" d="M45 12.5h15l-7.2 7.2H38.5z" />
    </g>
  </svg>
</template>

<style scoped>
.brand-mark {
  display: block;
  flex: none;
  overflow: visible;
}

.envelope {
  fill: #ffffff;
}

.wing-body {
  fill: #ff4b2b;
}

.wing-tip {
  fill: #ffc933;
}

.is-glyph .wing-body {
  fill: var(--livery-stripe-first);
  transition: fill var(--duration-slow);
}

.is-glyph .wing-tip {
  fill: var(--livery-stripe-second);
  transition: fill var(--duration-slow);
}
</style>

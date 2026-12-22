<script setup lang="ts">
/** 航空信封边缘的斜纹。静止时是装饰，流动时表示正在收发 */
defineProps<{ isFlowing?: boolean }>();
</script>

<template>
  <span class="airmail-stripe" :class="{ 'is-flowing': isFlowing }" aria-hidden="true" />
</template>

<style scoped>
.airmail-stripe {
  /* 一组“红、空、蓝、空”的总宽度，流动一个周期后首尾相接 */
  --stripe-period: 56px;

  position: relative;
  display: block;
  flex: none;
  height: var(--stripe-height, 8px);
  overflow: hidden;
}

.airmail-stripe::before {
  position: absolute;
  inset: 0 calc(-2 * var(--stripe-period));
  background: repeating-linear-gradient(
    90deg,
    var(--stripe-first) 0 14px,
    transparent 14px 28px,
    var(--stripe-second) 28px 42px,
    transparent 42px var(--stripe-period)
  );
  content: '';
  transform: skewX(-32deg);
}

.is-flowing::before {
  animation: stripe-flow 720ms linear infinite;
}

@keyframes stripe-flow {
  from {
    transform: translateX(0) skewX(-32deg);
  }

  to {
    transform: translateX(var(--stripe-period)) skewX(-32deg);
  }
}
</style>

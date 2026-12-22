<script setup lang="ts">
const { size = 16 } = defineProps<{ size?: number }>();
</script>

<template>
  <span class="spinner" role="status" aria-label="正在处理" :style="{ width: `${size}px`, height: `${size}px` }" />
</template>

<style scoped>
.spinner {
  display: inline-block;
  flex: none;
  border: 2px solid currentcolor;
  border-top-color: transparent;
  border-radius: 50%;
  opacity: 0.75;
  animation: spinner-rotate 0.8s linear infinite;
}

@keyframes spinner-rotate {
  to {
    transform: rotate(1turn);
  }
}
</style>

<script setup lang="ts">
import { computed } from 'vue';

/** 里程表式的数字：数值变化时逐位滚动。每一位从低位开始编号，进位时原有的数字不会错位 */
const { value } = defineProps<{ value: number }>();

const digits = computed(() => {
  const characters = [...String(Math.max(0, Math.trunc(value)))];
  return characters.map((character, index) => ({ place: characters.length - index, digit: Number(character) }));
});
</script>

<template>
  <span class="rolling-number">
    <span class="visually-hidden">{{ value }}</span>
    <span class="digits" aria-hidden="true">
      <span v-for="{ place, digit } in digits" :key="place" class="digit">
        <span class="strip" :style="{ transform: `translateY(${digit * -10}%)` }"><span v-for="number in 10" :key="number">{{ number - 1 }}</span></span>
      </span>
    </span>
  </span>
</template>

<style scoped>
.rolling-number,
.digits {
  display: inline-flex;
}

.digit {
  display: block;
  height: 1em;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.strip {
  display: grid;
  transition: transform var(--duration-spring) var(--ease-glide);
}
</style>

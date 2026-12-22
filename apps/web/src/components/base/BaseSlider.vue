<script setup lang="ts">
import { computed } from 'vue';

const value = defineModel<number>({ required: true });
const { min, max } = defineProps<{ label: string; min: number; max: number }>();
/** 拖动过程中只更新 v-model，松手后才触发 commit */
const emit = defineEmits<{ commit: [value: number] }>();

const filledRatio = computed(() => (value.value - min) / (max - min));
</script>

<template>
  <input v-model.number="value" class="slider" type="range" :aria-label="label" :min="min" :max="max" :style="{ '--filled-ratio': filledRatio }" @change="emit('commit', value)" />
</template>

<style scoped>
.slider {
  --thumb-size: 18px;
  /* 滑块中心走过的距离比轨道短一个滑块的宽度，填充色要对齐滑块中心 */
  --filled-width: calc(var(--thumb-size) / 2 + (100% - var(--thumb-size)) * var(--filled-ratio));

  width: 200px;
  height: 28px;
  padding: 0;
  border-radius: var(--radius-medium);
  background: none;
  appearance: none;
  cursor: pointer;
}

.slider::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 2px;
  background: linear-gradient(to right, var(--accent) var(--filled-width), var(--line) var(--filled-width));
}

.slider::-webkit-slider-thumb {
  width: var(--thumb-size);
  height: var(--thumb-size);
  margin-top: calc((4px - var(--thumb-size)) / 2);
  border: 0;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: inset 0 0 0 5px var(--surface-raised), 0 0 0 1px var(--accent);
  appearance: none;
  transition: box-shadow var(--duration-quick);
}

.slider:hover::-webkit-slider-thumb {
  box-shadow: inset 0 0 0 4px var(--surface-raised), 0 0 0 1px var(--accent);
}

.slider:active::-webkit-slider-thumb {
  box-shadow: inset 0 0 0 3px var(--surface-raised), 0 0 0 1px var(--accent);
}

.slider::-moz-range-track {
  height: 4px;
  border-radius: 2px;
  background: linear-gradient(to right, var(--accent) var(--filled-width), var(--line) var(--filled-width));
}

.slider::-moz-range-thumb {
  width: var(--thumb-size);
  height: var(--thumb-size);
  border: 0;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: inset 0 0 0 5px var(--surface-raised), 0 0 0 1px var(--accent);
}
</style>

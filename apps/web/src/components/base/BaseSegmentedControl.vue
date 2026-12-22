<script setup lang="ts" generic="TValue extends string | number">
import { useTemplateRef } from 'vue';
import { useGlidingIndicator } from '../../composables/use-gliding-indicator.ts';
import type { IconName } from '../../constants/icons.ts';
import BaseIcon from './BaseIcon.vue';

export interface SegmentOption<TOptionValue> {
  value: TOptionValue;
  label: string;
  icon?: IconName;
  /** 显示在文字之后的数量 */
  count?: number;
}

const selectedValue = defineModel<TValue>({ required: true });
const { options, isPlain = false } = defineProps<{
  options: ReadonlyArray<SegmentOption<TValue>>;
  label: string;
  /** 直接放在带色的底面上时，不需要外圈的底槽 */
  isPlain?: boolean;
}>();

/** 前倾的色块滑向新选中的一项 */
const container = useTemplateRef<HTMLElement>('container');
const indicator = useGlidingIndicator({ container, selector: '[aria-checked="true"]', sources: [selectedValue, () => options] });
</script>

<template>
  <div ref="container" class="segmented" :class="{ 'is-plain': isPlain }" role="radiogroup" :aria-label="label">
    <span
      class="indicator"
      :class="{ 'is-ready': indicator.isReady, 'is-visible': indicator.isVisible }"
      :style="{ width: `${indicator.width}px`, height: `${indicator.height}px`, transform: `translate(${indicator.left}px, ${indicator.top}px) skewX(var(--slant))` }"
      aria-hidden="true"
    />
    <button
      v-for="option in options"
      :key="option.value"
      class="segment"
      type="button"
      role="radio"
      :aria-checked="option.value === selectedValue"
      @click="selectedValue = option.value"
    >
      <BaseIcon v-if="option.icon" :name="option.icon" :size="15" />
      {{ option.label }}
      <span v-if="option.count !== undefined" class="count">{{ option.count }}</span>
    </button>
  </div>
</template>

<style scoped>
.segmented {
  position: relative;
  display: inline-flex;
  gap: 4px;
  padding: 4px 7px;
  border-radius: var(--radius-medium);
  background: var(--surface-hover);
}

.segmented.is-plain {
  padding: 0;
  background: none;
}

.indicator {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: 5px;
  background: var(--accent);
  opacity: 0;
}

.indicator.is-visible {
  opacity: 1;
}

.indicator.is-ready {
  transition:
    transform var(--duration-spring) var(--ease-glide),
    width var(--duration-normal) var(--ease-out),
    background-color var(--duration-slow);
}

.segment {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 13px;
  border-radius: 5px;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 560;
  white-space: nowrap;
  transition: color var(--duration-normal);
}

.segment:hover {
  color: var(--text-primary);
}

.segment[aria-checked='true'] {
  color: var(--text-on-accent);
  font-weight: 700;
}

.count {
  font: 600 12px/1 var(--font-postal);
  opacity: 0.8;
}
</style>

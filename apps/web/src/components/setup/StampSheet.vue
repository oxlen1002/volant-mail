<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import { PROVIDER_CATALOG, type ProviderId } from '@volant/shared/providers';
import { computed, useTemplateRef } from 'vue';
import { FULL_STAMP } from '../../constants/stamp-formats.ts';
import BrandMark from '../brand/BrandMark.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';

/**
 * 一整版服务商邮票。14 枚邮票加 1 枚附票，正好拼满 5×3 或 3×5。
 * 筛选时只是让其余邮票变淡，位置始终不动，熟悉之后凭位置就能找到。
 */
const { selectedId, matchedIds, columns } = defineProps<{
  selectedId: ProviderId | null;
  matchedIds: ReadonlySet<ProviderId>;
  columns: number;
}>();
const emit = defineEmits<{ select: [providerId: ProviderId] }>();

const sheet = useTemplateRef<HTMLElement>('sheet');
const rows = computed(() => Math.ceil((PROVIDER_CATALOG.length + 1) / columns));
const canvas = computed(() => ({ width: columns * FULL_STAMP.width, height: rows.value * FULL_STAMP.height }));

/** 边纸一侧的半圆齿孔；邮票自身已经带有另一半 */
const marginHoles = computed(() => {
  const { width, height } = canvas.value;
  const { holeRadius } = FULL_STAMP;
  const stepX = FULL_STAMP.width / FULL_STAMP.columns;
  const stepY = FULL_STAMP.height / FULL_STAMP.rows;
  const hole = (x: number, y: number): string => `M${x - holeRadius} ${y}a${holeRadius} ${holeRadius} 0 1 0 ${holeRadius * 2} 0a${holeRadius} ${holeRadius} 0 1 0 ${-holeRadius * 2} 0`;
  const positions = (length: number, step: number): number[] => Array.from({ length: Math.round(length / step) }, (_, index) => (index + 0.5) * step);
  return [
    ...positions(width, stepX).flatMap((x) => [hole(x, 0), hole(x, height)]),
    ...positions(height, stepY).flatMap((y) => [hole(0, y), hole(width, y)]),
  ].join('');
});

const PRINTING_COLORS = ['#ff4b2b', '#ff9a3d', '#ffc933', '#14754a', '#1534d1', '#5b1f8a'];

function getStampElement(providerId: ProviderId): HTMLElement | null {
  return sheet.value?.querySelector<HTMLElement>(`[data-provider="${providerId}"]`) ?? null;
}

/** 用方向键在邮票之间移动，与视觉上的行列一致 */
function moveFocus(event: KeyboardEvent, currentIndex: number): void {
  const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
  const step = steps[event.key];
  const target = step === undefined ? undefined : PROVIDER_CATALOG[currentIndex + step];
  if (target) {
    event.preventDefault();
    getStampElement(target.id)?.focus();
  }
}

defineExpose({ getStampRect: (providerId: ProviderId): DOMRect | null => getStampElement(providerId)?.getBoundingClientRect() ?? null });
</script>

<template>
  <div class="sheet" :style="{ '--columns': columns }">
    <p class="margin-text">
      <span>{{ PRODUCT_NAME }} · 邮箱服务商</span>
      <span>全张 {{ PROVIDER_CATALOG.length }} 枚</span>
    </p>
    <div ref="sheet" class="grid" role="group" aria-label="选择邮箱服务商">
      <svg class="margin-holes" :viewBox="`0 0 ${canvas.width} ${canvas.height}`" aria-hidden="true"><path :d="marginHoles" /></svg>
      <button
        v-for="(provider, index) in PROVIDER_CATALOG"
        :key="provider.id"
        class="cell"
        :class="{ 'is-taken': provider.id === selectedId, 'is-unmatched': !matchedIds.has(provider.id) }"
        type="button"
        :data-provider="provider.id"
        :style="{ '--order': index }"
        :aria-pressed="provider.id === selectedId"
        :aria-label="`${provider.name}，${provider.domainSummary}，${provider.credentialBadge}`"
        @click="emit('select', provider.id)"
        @keydown="moveFocus($event, index)"
      >
        <ProviderStamp :provider-id="provider.id" variant="full" :width="FULL_STAMP.width" />
      </button>
      <!-- 附票：真实的整版邮票常用它印说明 -->
      <div class="cell label-stamp">
        <svg :viewBox="`0 0 ${FULL_STAMP.width} ${FULL_STAMP.height}`" aria-hidden="true"><path :d="FULL_STAMP.outline" /></svg>
        <div class="label-text">
          <BrandMark :size="26" />
          <p>不确定是哪家？写下邮箱地址自动识别</p>
        </div>
      </div>
    </div>
    <p class="margin-text">
      <span class="color-marks" aria-hidden="true"><i v-for="color in PRINTING_COLORS" :key="color" :style="{ background: color }" /></span>
      <span>撕下一枚，贴到信封上</span>
    </p>
  </div>
</template>

<style scoped>
.sheet {
  /* 宽高都取整数像素，相邻邮票之间才不会露出细缝；6 是宽高比 6:7 的公约数 */
  --stamp-width: round(down, clamp(90px, var(--stamp-basis, 9.2vw), 132px), 6px);
  --stamp-paper: light-dark(#ffffff, #dde2f3);
  /* 齿孔是镂空的，看到的是整页的涂装 */
  --sheet-hole: var(--surface-sidebar);

  width: fit-content;
  padding: 0 22px;
  border-radius: 4px;
  background: var(--stamp-paper);
  box-shadow: 0 26px 70px rgb(0 0 0 / 30%);
  color: #434b6b;
}

.margin-text {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 30px;
  font: 600 11px var(--font-postal);
  letter-spacing: 0.12em;
}

.color-marks {
  display: flex;
  gap: 5px;
}

.color-marks i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.grid {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--columns), var(--stamp-width));
  background: var(--sheet-hole);
  transition: background-color var(--duration-slow);
}

.margin-holes {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  fill: var(--sheet-hole);
  transition: fill var(--duration-slow);
}

.cell {
  position: relative;
  width: var(--stamp-width);
  height: calc(var(--stamp-width) * 7 / 6);
  transition:
    transform var(--duration-spring) var(--ease-spring),
    filter var(--duration-normal);
  animation: stamp-print 420ms calc(var(--order, 14) * 28ms) var(--ease-out) backwards;
}

@keyframes stamp-print {
  from {
    opacity: 0;
    transform: scale(1.18);
  }
}

/* 只放大最外层的画布，邮票内部的图案有自己的尺寸 */
.cell > :deep(.stamp),
.label-stamp > svg {
  width: 100%;
  height: 100%;
}

.cell :deep(.paper),
.label-stamp path {
  fill: var(--stamp-paper);
}

button.cell:hover,
button.cell:focus-visible {
  z-index: 2;
  filter: drop-shadow(0 12px 16px rgb(11 18 48 / 40%));
  transform: translateY(-9px) rotate(-4deg) scale(1.1);
}

button.cell:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -8px;
  box-shadow: none;
}

/* 只让印刷的图案褪色，纸张保持原样，整版看起来仍然干净 */
.cell :deep(.stamp > :not(.paper)) {
  transition: opacity var(--duration-normal);
}

.is-unmatched :deep(.stamp > :not(.paper)) {
  opacity: 0.13;
}

.is-taken {
  pointer-events: none;
}

/* 撕走之后露出衬纸，仍能看出缺的是哪一枚 */
.is-taken > :deep(.stamp) {
  opacity: 0;
}

.is-taken::after {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: rgb(255 255 255 / 86%);
  content: '已贴到信封';
  font-size: 12px;
}

.label-text {
  position: absolute;
  inset: 9% 11%;
  display: grid;
  gap: 8px;
  place-content: center;
  justify-items: center;
  padding: 0 7px;
  border: 1px dashed rgb(67 75 107 / 42%);
  font-size: clamp(10px, calc(var(--stamp-width) * 0.092), 12px);
  line-height: 1.5;
  text-align: center;
  text-wrap: balance;
}
</style>

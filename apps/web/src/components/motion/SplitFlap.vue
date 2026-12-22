<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useMotion } from '../../composables/use-motion.ts';

/**
 * 机场航显的翻牌。文字变化时各格依次翻过几张别的牌，再停在新的字上；
 * 没有变化的格子保持不动，视线会自然落在真正更新的那一处。
 */
const { text, length, order = 0 } = defineProps<{
  text: string;
  /** 固定的格数；文字靠右排，不足的格子留空 */
  length: number;
  /** 在整块牌面里的先后顺序，用来错开起翻的时间 */
  order?: number;
}>();

const TURN_MS = 104;
const MIN_TURN_COUNT = 3;
const BLANK = ' ';
/** 途中翻过的牌：数字格只翻数字，汉字格只翻汉字，不会出现突兀的字形 */
const DIGIT_FLAPS = '0123456789';
const WORD_FLAPS = '准点同步离线登录收信';

interface FlapCell {
  current: string;
  previous: string;
  turnCount: number;
}

interface PendingCell {
  startTick: number;
  remainingTurns: number;
}

const { isMotionReduced } = useMotion();
const cells = ref<FlapCell[]>(Array.from({ length }, () => ({ current: BLANK, previous: BLANK, turnCount: 0 })));
const targetCharacters = computed(() => [...text].slice(0, length).join('').padStart(length, BLANK));

let ticker = 0;
let tickCount = 0;
let pendingCells = new Map<number, PendingCell>();

function pickPassingFlap(target: string): string {
  const flaps = /\p{Script=Han}/u.test(target) ? WORD_FLAPS : DIGIT_FLAPS;
  return flaps[Math.floor(Math.random() * flaps.length)] ?? BLANK;
}

function turnCell(index: number, nextCharacter: string): void {
  const cell = cells.value[index];
  if (cell) {
    cells.value[index] = { current: nextCharacter, previous: cell.current, turnCount: cell.turnCount + 1 };
  }
}

function stop(): void {
  clearInterval(ticker);
  ticker = 0;
}

function tick(): void {
  tickCount += 1;
  for (const [index, pending] of pendingCells) {
    if (tickCount < pending.startTick) {
      continue;
    }
    pending.remainingTurns -= 1;
    const target = targetCharacters.value[index] ?? BLANK;
    turnCell(index, pending.remainingTurns > 0 ? pickPassingFlap(target) : target);
    if (pending.remainingTurns <= 0) {
      pendingCells.delete(index);
    }
  }
  if (pendingCells.size === 0) {
    stop();
  }
}

watch(
  targetCharacters,
  (characters) => {
    const changedIndexes = [...characters].flatMap((character, index) => (cells.value[index]?.current === character ? [] : [index]));
    if (isMotionReduced.value) {
      changedIndexes.forEach((index) => turnCell(index, characters[index] ?? BLANK));
      return;
    }
    tickCount = 0;
    pendingCells = new Map(changedIndexes.map((index) => [index, { startTick: order + index, remainingTurns: MIN_TURN_COUNT + (index % 2) }]));
    if (ticker === 0 && pendingCells.size > 0) {
      ticker = window.setInterval(tick, TURN_MS);
    }
  },
  { immediate: true },
);

onBeforeUnmount(stop);
</script>

<template>
  <span class="split-flap">
    <span class="visually-hidden">{{ text }}</span>
    <span v-for="(cell, index) in cells" :key="index" class="cell" aria-hidden="true" :style="{ '--turn-duration': `${TURN_MS}ms` }">
      <span class="half is-upper">{{ cell.current }}</span>
      <span class="half is-lower">{{ cell.previous }}</span>
      <!-- 换 key 让每次翻牌都从头播放 -->
      <span :key="`fall-${cell.turnCount}`" class="half is-upper is-falling">{{ cell.previous }}</span>
      <span :key="`land-${cell.turnCount}`" class="half is-lower is-landing">{{ cell.current }}</span>
    </span>
  </span>
</template>

<style scoped>
.split-flap {
  display: inline-flex;
  gap: 2px;
}

.cell {
  position: relative;
  width: var(--flap-width, 17px);
  height: var(--flap-height, 26px);
  color: var(--flap-color, #ffc933);
  font: 700 var(--flap-font-size, 17px) / var(--flap-height, 26px) var(--font-postal);
  text-align: center;
}

.half {
  position: absolute;
  inset: 0;
  overflow: hidden;
  /* DIN 字形在行内偏上，往下找补才是视觉居中 */
  padding-top: 1.5px;
  border-radius: 3px;
  background: linear-gradient(#26326b, #1b2553);
}

.is-upper {
  clip-path: inset(0 0 calc(50% + 0.6px) 0);
}

.is-lower {
  clip-path: inset(calc(50% + 0.6px) 0 0 0);
}

/* 上半张牌倒下，露出后面的新字；随后新字的下半张落到位 */
.is-falling {
  animation: flap-fall calc(var(--turn-duration) / 2) ease-in both;
}

.is-landing {
  animation: flap-land calc(var(--turn-duration) / 2) calc(var(--turn-duration) / 2) ease-out both;
}

@keyframes flap-fall {
  from {
    transform: perspective(160px) rotateX(0);
  }

  to {
    transform: perspective(160px) rotateX(-90deg);
  }
}

@keyframes flap-land {
  from {
    transform: perspective(160px) rotateX(90deg);
  }

  to {
    transform: perspective(160px) rotateX(0);
  }
}
</style>

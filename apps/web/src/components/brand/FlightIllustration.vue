<script setup lang="ts">
import { useId } from 'vue';

/** 空状态插画：纸飞机绕一个圈飞进来，身后留下虚线航迹，之后在原处轻轻浮动 */
const { width = 240 } = defineProps<{ width?: number }>();

const VIEW_WIDTH = 280;
const VIEW_HEIGHT = 136;
const FLIGHT_PATH = 'M10 122C62 122 96 104 112 76S146 22 168 40 156 92 130 78 150 20 246 34';
/** 前倾的云带：位置、长度与飘动的快慢各不相同 */
const CLOUDS = [
  { x: 28, y: 44, width: 74, height: 12, duration: 9 },
  { x: 176, y: 82, width: 92, height: 14, duration: 12 },
  { x: 74, y: 102, width: 120, height: 9, duration: 15 },
  { x: 196, y: 108, width: 44, height: 9, duration: 8 },
] as const;

const idPrefix = useId();
</script>

<template>
  <svg class="flight" :viewBox="`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`" :width="width" :height="(width * VIEW_HEIGHT) / VIEW_WIDTH" aria-hidden="true">
    <defs>
      <!-- 航迹随飞机一点点露出来 -->
      <mask :id="`${idPrefix}-trail`" maskUnits="userSpaceOnUse" x="0" y="0" :width="VIEW_WIDTH" :height="VIEW_HEIGHT">
        <path class="trail-reveal" :d="FLIGHT_PATH" pathLength="1" />
      </mask>
    </defs>
    <rect
      v-for="cloud in CLOUDS"
      :key="cloud.y"
      class="cloud"
      :x="cloud.x"
      :y="cloud.y"
      :width="cloud.width"
      :height="cloud.height"
      rx="2"
      :style="{ animationDuration: `${cloud.duration}s` }"
    />
    <path class="trail" :d="FLIGHT_PATH" :mask="`url(#${idPrefix}-trail)`" />
    <g class="hover">
      <g class="plane" :style="{ offsetPath: `path('${FLIGHT_PATH}')` }">
        <path class="wing-far" d="M22 0-16-14-7 0z" />
        <path class="wing-near" d="M22 0-7 0-16 14z" />
        <path class="keel" d="M22 0-7 0-10 10-1 4.600z" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
.flight {
  display: block;
  overflow: visible;
}

.cloud {
  fill: var(--accent);
  opacity: 0.13;
  transform: skewX(var(--slant));
  transform-box: fill-box;
  animation: cloud-drift 12s ease-in-out infinite alternate;
}

.trail {
  fill: none;
  stroke: var(--text-tertiary);
  stroke-dasharray: 1 9;
  stroke-linecap: round;
  stroke-width: 3;
}

.trail-reveal {
  fill: none;
  stroke: #ffffff;
  stroke-dasharray: 1;
  stroke-width: 12;
  animation: trail-reveal 1700ms 120ms var(--ease-in-out) both;
}

.plane {
  offset-rotate: auto;
  animation: plane-fly 1700ms 120ms var(--ease-in-out) both;
}

.wing-far {
  fill: var(--accent);
}

.wing-near {
  fill: var(--accent-strong);
}

.keel {
  fill: var(--signal);
}

.hover {
  animation: plane-hover 2.6s 1900ms ease-in-out infinite alternate;
}

@keyframes cloud-drift {
  from {
    transform: translateX(-7px) skewX(var(--slant));
  }

  to {
    transform: translateX(9px) skewX(var(--slant));
  }
}

@keyframes trail-reveal {
  from {
    stroke-dashoffset: 1;
  }

  to {
    stroke-dashoffset: 0;
  }
}

@keyframes plane-fly {
  from {
    offset-distance: 0%;
  }

  to {
    offset-distance: 100%;
  }
}

@keyframes plane-hover {
  to {
    transform: translateY(-5px);
  }
}
</style>

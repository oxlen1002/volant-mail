<script setup lang="ts">
import type { ActiveLivery } from '../../constants/liveries.ts';

/** 整块涂装。切换邮箱时，新涂装沿着前倾的边缘从左到右刷过旧的一层 */
const { artwork = 'tail' } = defineProps<{
  active: ActiveLivery;
  /** tail：侧栏底部的机尾饰带；poster：铺满整页的大幅饰带 */
  artwork?: 'tail' | 'poster';
}>();

/** 与样式里的刷漆动画时长一致，旧的一层要留到新的完全盖住之后 */
const REPAINT_DURATION_MS = 640;

const ARTWORKS = {
  tail: {
    viewBox: '0 0 260 420',
    bands: { light: 'M-40 420 260 150v96L66 420z', dark: 'M66 420 260 246v70L144 420z', first: 'M144 420 260 316v26l-87 78z', second: 'm173 420 87-78v18l-67 60z' },
  },
  poster: {
    viewBox: '0 0 1440 900',
    bands: { light: 'M190 900 1190 0h330L520 900z', dark: 'M520 900 1440 72v196L738 900z', first: 'M738 900 1440 268v86L834 900z', second: 'M834 900 1440 354v48L888 900z' },
  },
} as const;
</script>

<template>
  <div class="coats" aria-hidden="true">
    <Transition name="coat" :duration="REPAINT_DURATION_MS">
      <div
        :key="active.id"
        class="coat"
        :style="{ '--coat-body': active.livery.body, '--coat-first': active.livery.stripes[0], '--coat-second': active.livery.stripes[1] }"
      >
        <svg class="fin" :class="`is-${artwork}`" :viewBox="ARTWORKS[artwork].viewBox" preserveAspectRatio="xMaxYMax slice">
          <path v-for="(outline, name) in ARTWORKS[artwork].bands" :key="name" class="band" :class="`is-${name}`" :d="outline" />
        </svg>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.coats {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
}

.coat {
  position: absolute;
  inset: 0;
  background: light-dark(var(--coat-body), color-mix(in oklab, var(--coat-body) 52%, #04060f));
}

.fin {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 100%;
}

.fin.is-tail {
  height: min(420px, 60%);
}

.fin.is-poster {
  height: 100%;
}

.is-light {
  fill: rgb(255 255 255 / 7%);
}

.is-dark {
  fill: rgb(0 0 0 / 13%);
}

.is-first {
  fill: var(--coat-first);
}

.is-second {
  fill: var(--coat-second);
}

.coat-enter-active {
  animation: coat-wipe 640ms var(--ease-in-out) both;
}

.coat-enter-active .band {
  animation: band-rise 760ms var(--ease-out) both;
}

.coat-enter-active .is-dark {
  animation-delay: 60ms;
}

.coat-enter-active .is-first {
  animation-delay: 120ms;
}

.coat-enter-active .is-second {
  animation-delay: 170ms;
}

@keyframes coat-wipe {
  from {
    clip-path: polygon(0 0, 0 0, -45% 100%, -45% 100%);
  }

  to {
    clip-path: polygon(0 0, 145% 0, 100% 100%, -45% 100%);
  }
}

@keyframes band-rise {
  from {
    transform: translate(-120px, 108px);
  }
}
</style>

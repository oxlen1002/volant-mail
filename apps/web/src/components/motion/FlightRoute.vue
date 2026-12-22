<script setup lang="ts">
import BaseIcon from '../base/BaseIcon.vue';

/** 航线进度：飞机沿虚线前进，飞过的部分变成实线。不传进度时一趟趟地飞，表示还不知道要多久 */
const { progress = null } = defineProps<{
  /** 0 到 1 */
  progress?: number | null;
  label: string;
}>();
</script>

<template>
  <div
    class="flight-route"
    :class="{ 'is-indeterminate': progress === null }"
    :style="{ '--progress': progress ?? 0 }"
    role="progressbar"
    :aria-label="label"
    :aria-valuenow="progress === null ? undefined : Math.round(progress * 100)"
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <span class="line" />
    <span class="flown" />
    <span class="plane"><BaseIcon name="airplane-fill" :size="18" /></span>
  </div>
</template>

<style scoped>
.flight-route {
  --plane-size: 18px;

  position: relative;
  height: var(--plane-size);
  overflow: clip;
  color: var(--route-color, var(--accent));
  container-type: inline-size;
}

.line,
.flown {
  position: absolute;
  top: calc(50% - 1px);
  left: 0;
  height: 2px;
}

.line {
  right: 0;
  background: repeating-linear-gradient(90deg, currentcolor 0 5px, transparent 5px 11px);
  opacity: 0.38;
}

.flown {
  width: 100%;
  background: currentcolor;
  transform: scaleX(var(--progress));
  transform-origin: 0 50%;
  transition: transform var(--duration-slow) var(--ease-out);
}

.plane {
  position: absolute;
  top: 0;
  left: 0;
  /* 图标机头朝上，转成朝右飞行；底色盖住身下的虚线 */
  background: var(--route-surface, var(--surface-paper));
  translate: calc(var(--progress) * (100cqw - var(--plane-size))) 0;
  transition: translate var(--duration-slow) var(--ease-out);
}

.plane .icon {
  rotate: 90deg;
}

.is-indeterminate .flown {
  display: none;
}

.is-indeterminate .plane {
  animation: route-fly 1.9s cubic-bezier(0.45, 0.2, 0.55, 0.8) infinite;
}

@keyframes route-fly {
  from {
    translate: calc(-1 * var(--plane-size)) 0;
  }

  to {
    translate: 100cqw 0;
  }
}

/* 精简动画时停在中途，仍然看得出正在进行 */
:root[data-motion='reduced'] .is-indeterminate .plane {
  animation: none;
  translate: calc(50cqw - var(--plane-size) / 2) 0;
}
</style>

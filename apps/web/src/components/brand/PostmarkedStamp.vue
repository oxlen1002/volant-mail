<script setup lang="ts">
import PostMark from './PostMark.vue';

/**
 * 盖着邮戳的邮票。邮戳分两层：露在信封上的部分随界面深浅变化；压在邮票上的部分始终是深色墨迹，
 * 因为邮票的纸不会随深色模式变暗。位置由父组件通过 --postmark-top 与 --postmark-right 指定。
 */
defineProps<{
  /** 传 null 表示还没有盖戳 */
  postmark: { domain: string; timestamp: number; size: number; caption?: string } | null;
  /** 出现时播放盖戳动画 */
  isAnimated?: boolean;
}>();
</script>

<template>
  <div class="postmarked-stamp" :class="{ 'is-animated': isAnimated }">
    <PostMark v-if="postmark" class="imprint" v-bind="postmark" />
    <slot />
    <div v-if="postmark" class="on-stamp" aria-hidden="true">
      <div class="upright"><PostMark class="imprint" v-bind="postmark" /></div>
    </div>
  </div>
</template>

<style scoped>
.postmarked-stamp {
  position: relative;
}

.imprint {
  position: absolute;
  top: var(--postmark-top);
  right: var(--postmark-right);
  opacity: 0.84;
  pointer-events: none;
}

.on-stamp,
.upright {
  position: absolute;
  inset: 0;
  transform-origin: 0 0;
}

/* 裁切范围与邮票重合；邮票贴歪时，里面的邮戳再转回来，与下层对齐 */
.on-stamp {
  overflow: hidden;
  rotate: var(--stamp-rotation, 0deg);
  color-scheme: only light;
  pointer-events: none;
}

.upright {
  rotate: calc(-1 * var(--stamp-rotation, 0deg));
}

/* 邮戳先加速砸下，墨迹在接触的一瞬间留住；邮票随之被压得一沉 */
.is-animated {
  animation: stamp-press 260ms calc(var(--postmark-delay, 0ms) + 170ms) var(--ease-out) both;
}

.is-animated .imprint {
  animation: postmark-land 240ms var(--postmark-delay, 0ms) cubic-bezier(0.6, 0, 0.9, 0.6) both;
}

@keyframes postmark-land {
  from {
    opacity: 0;
    transform: scale(2.3) rotate(-14deg);
  }

  70% {
    opacity: 0.84;
  }

  to {
    opacity: 0.84;
    transform: none;
  }
}

@keyframes stamp-press {
  0% {
    transform: none;
  }

  28% {
    transform: translateY(3px) scale(0.965);
  }
}
</style>

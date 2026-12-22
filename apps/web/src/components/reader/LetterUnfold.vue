<script setup lang="ts">
/** 打开一封信：折起的上下两片纸面向外翻开，露出里面的正文。由父组件更换 key 来重新播放 */
const emit = defineEmits<{ finished: [] }>();
</script>

<template>
  <div class="unfolding" aria-hidden="true">
    <div class="leaf is-upper" />
    <div class="leaf is-lower" @animationend="emit('finished')" />
  </div>
</template>

<style scoped>
/* 只有两片合成层，不参与布局，也不拦截点击：信已经可以读、可以滚动 */
.unfolding {
  position: absolute;
  inset: 0;
  z-index: 3;
  overflow: hidden;
  perspective: 1500px;
  pointer-events: none;
}

.leaf {
  position: absolute;
  right: 0;
  left: 0;
  height: 50%;
  backface-visibility: hidden;
  will-change: transform;
}

/* 纸面越靠近折痕越暗，翻动时看得出厚度 */
.is-upper {
  top: 0;
  background: linear-gradient(var(--surface-paper) 45%, var(--fold-shade));
  transform-origin: 50% 0;
  animation: leaf-up 440ms var(--ease-in-out) both;
}

.is-lower {
  bottom: 0;
  background: linear-gradient(var(--fold-shade), var(--surface-paper) 55%);
  transform-origin: 50% 100%;
  animation: leaf-down 440ms var(--ease-in-out) both;
}

.leaf {
  --fold-shade: color-mix(in oklab, var(--livery-body) 13%, var(--surface-paper));
}

@keyframes leaf-up {
  70% {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: rotateX(92deg);
  }
}

@keyframes leaf-down {
  70% {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: rotateX(-92deg);
  }
}
</style>

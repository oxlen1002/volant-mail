<script setup lang="ts">
/** 跟在正在写出的文字后面的光标，倾角与航空斜纹一致 */
</script>

<template><span class="typing-cursor" aria-hidden="true" /></template>

<style scoped>
.typing-cursor {
  display: inline-block;
  width: 0.42em;
  height: 0.94em;
  margin-left: 0.28em;
  background: var(--cursor-color, var(--signal));
  transform: skewX(var(--slant));
  vertical-align: -0.1em;
  animation: cursor-blink 0.9s steps(2, jump-none) infinite;
}

@keyframes cursor-blink {
  to {
    opacity: 0.2;
  }
}
</style>

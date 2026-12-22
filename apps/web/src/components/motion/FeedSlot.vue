<script setup lang="ts">
/** 出纸口：内容像刚打印好的票据一样从上沿送出来，收起时原路退回，下面的内容随之平滑移动 */
defineProps<{ isOpen: boolean }>();
</script>

<template>
  <Transition name="feed">
    <div v-if="isOpen" class="feed-slot">
      <div class="window"><div class="sheet"><slot /></div></div>
    </div>
  </Transition>
</template>

<style scoped>
/*
 * --feed-gap 是票据与下面内容之间的距离，会随票据一起展开。
 * 放在有间距的网格里时，网格间距会在出现的一瞬间把下面的内容推开，用 --feed-grid-gap 抵消掉。
 */
.feed-slot {
  display: grid;
  grid-template-rows: 1fr;
  margin-bottom: calc(-1 * var(--feed-grid-gap, 0px));
}

/* 只裁上下两边，左右的投影照常露出来；上沿多留一点，不裁到票据的描边 */
.window {
  min-width: 0;
  min-height: 0;
  margin-top: -2px;
  overflow: visible clip;
}

.sheet {
  padding-top: 2px;
  padding-bottom: var(--feed-gap, 0px);
}

.feed-enter-active,
.feed-leave-active {
  transition: grid-template-rows var(--duration-slow) var(--ease-out);
}

/* 位移与高度同步变化，票据的下沿正好贴着出纸口的下沿 */
.feed-enter-active .sheet,
.feed-leave-active .sheet {
  transition: transform var(--duration-slow) var(--ease-out);
}

.feed-enter-from,
.feed-leave-to {
  grid-template-rows: 0fr;
}

.feed-enter-from .sheet,
.feed-leave-to .sheet {
  transform: translateY(-100%);
}
</style>

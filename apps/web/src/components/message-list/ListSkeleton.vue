<script setup lang="ts">
const { isCompact } = defineProps<{ isCompact: boolean }>();

const ROW_COUNT = 9;
/** 每行的宽度略有不同，看起来更像真实内容 */
const LINE_WIDTHS = [62, 48, 70, 55, 66, 44, 58, 72, 50];
</script>

<template>
  <div class="skeleton" role="status" aria-label="正在加载邮件">
    <div v-for="index in ROW_COUNT" :key="index" class="row" :class="{ 'is-compact': isCompact }">
      <span class="avatar" />
      <span class="lines">
        <span :style="{ width: `${LINE_WIDTHS[index - 1]! * 0.6}%` }" />
        <span :style="{ width: `${LINE_WIDTHS[index - 1]!}%` }" />
        <span v-if="!isCompact" :style="{ width: `${LINE_WIDTHS[(index + 3) % ROW_COUNT]! + 18}%` }" />
      </span>
    </div>
  </div>
</template>

<style scoped>
.skeleton {
  position: relative;
  padding-top: 8px;
  overflow: hidden;
}

/* 一道前倾的光带扫过占位块 */
.skeleton::after {
  position: absolute;
  inset: 0 -40%;
  background: linear-gradient(90deg, transparent 40%, color-mix(in srgb, var(--surface-canvas) 76%, transparent) 50%, transparent 60%);
  content: '';
  animation: skeleton-sweep 1.15s linear infinite;
}

.row {
  display: flex;
  gap: 12px;
  height: 94px;
  padding: 14px 24px 0 26px;
}

.row.is-compact {
  height: 62px;
}

.avatar {
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: var(--radius-medium);
  background: var(--surface-pressed);
}

.lines {
  display: grid;
  flex: 1;
  align-content: start;
  gap: 10px;
  padding-top: 4px;
}

.lines span {
  height: 10px;
  border-radius: 5px;
  background: var(--surface-pressed);
}

@keyframes skeleton-sweep {
  from {
    transform: translateX(-50%) skewX(var(--slant));
  }

  to {
    transform: translateX(50%) skewX(var(--slant));
  }
}
</style>

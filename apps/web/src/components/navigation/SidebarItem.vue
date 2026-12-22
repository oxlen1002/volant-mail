<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { useLandmark } from '../../composables/use-landmark.ts';
import type { IconName } from '../../constants/icons.ts';
import BaseIcon from '../base/BaseIcon.vue';
import RollingNumber from '../motion/RollingNumber.vue';

const {
  count = 0,
  depth = 0,
  isActive = false,
  isCompact = false,
  isNested = false,
  landmark,
} = defineProps<{
  to: RouteLocationRaw;
  label: string;
  icon?: IconName;
  count?: number;
  /** 需要用户注意的数量用信号色的斜角标标出 */
  isCountImportant?: boolean;
  /** 自定义文件夹的层级 */
  depth?: number;
  isActive?: boolean;
  /** 侧栏收起时只显示图标 */
  isCompact?: boolean;
  /** 账户内部的文件夹，尺寸略小 */
  isNested?: boolean;
  /** 作为飞行动画落点时的名字，例如寄出的信会飞向“已发送” */
  landmark?: string;
}>();

const MAX_DISPLAY_COUNT = 9999;
const NESTED_INDENT_PX = 13;

const leading = useTemplateRef<HTMLElement>('leading');
useLandmark(() => landmark, leading);
</script>

<template>
  <RouterLink
    v-tooltip="isCompact ? label : ''"
    class="item"
    :class="{ 'is-active': isActive, 'is-compact': isCompact, 'is-nested': isNested }"
    :to="to"
    :aria-current="isActive ? 'page' : undefined"
    :aria-label="isCompact ? label : undefined"
    :style="depth > 0 ? { paddingLeft: `${38 + depth * NESTED_INDENT_PX}px` } : undefined"
    draggable="false"
  >
    <span ref="leading" class="leading"><slot name="leading"><BaseIcon v-if="icon" :name="icon" :size="isNested ? 16 : 18" /></slot></span>
    <span v-if="!isCompact" class="label truncate">{{ label }}</span>
    <Transition name="count">
      <span v-if="count > 0" class="count" :class="{ 'is-important': isCountImportant }">
        <span class="count-text"><RollingNumber :value="Math.min(count, MAX_DISPLAY_COUNT)" />{{ count > MAX_DISPLAY_COUNT ? '+' : '' }}</span>
      </span>
    </Transition>
    <slot name="trailing" />
  </RouterLink>
</template>

<style scoped>
.item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 11px;
  height: 36px;
  padding: 0 11px;
  border-radius: var(--radius-medium);
  color: var(--text-on-sidebar-soft);
  text-decoration: none;
  transition:
    background-color var(--duration-quick),
    color var(--duration-normal);
}

.item:hover {
  background: rgb(255 255 255 / 11%);
  color: var(--text-on-sidebar);
}

.item:focus-visible {
  border-radius: var(--radius-medium);
  box-shadow: inset 0 0 0 2px var(--text-on-sidebar);
}

/* 白色底块由侧栏统一绘制并在各项之间滑动，这里只换文字颜色 */
.is-active,
.is-active:hover {
  background: transparent;
  color: var(--surface-sidebar);
  font-weight: 650;
}

.is-active:focus-visible {
  box-shadow: inset 0 0 0 2px var(--surface-sidebar);
}

.leading {
  display: inline-flex;
  flex: none;
  transition: transform var(--duration-spring) var(--ease-spring);
}

.item:hover .leading {
  transform: translateX(2px) rotate(-7deg);
}

.is-active .leading,
.is-active:hover .leading {
  transform: none;
}

.label {
  flex: 1;
}

.count {
  font: 600 13px/1 var(--font-postal);
}

.count-text {
  display: inline-flex;
}

/* 前倾的信号色角标，文字再扶正 */
.count.is-important {
  padding: 4px 8px 3px;
  border-radius: 3px;
  background: var(--livery-stripe-first);
  color: #10142b;
  font-weight: 700;
  transform: skewX(var(--slant));
}

.count.is-important .count-text {
  transform: skewX(calc(-1 * var(--slant)));
}

.count-enter-active,
.count-leave-active {
  transition:
    opacity var(--duration-normal),
    scale var(--duration-spring) var(--ease-spring);
}

.count-enter-from,
.count-leave-to {
  opacity: 0;
  scale: 0.3;
}

.is-nested {
  height: 31px;
  padding-left: 38px;
  font-size: 13px;
}

.is-compact {
  justify-content: center;
  width: 44px;
  height: 40px;
  padding: 0;
}

.is-compact .count {
  position: absolute;
  top: 1px;
  right: 0;
  padding: 2px 4px 1px;
  border-radius: 3px;
  background: var(--livery-stripe-first);
  color: #10142b;
  font-size: 10.5px;
  font-weight: 700;
}
</style>

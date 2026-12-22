<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Toast } from '../../stores/toast-store.ts';
import BaseIcon from '../base/BaseIcon.vue';

const { toast } = defineProps<{ toast: Toast }>();
const emit = defineEmits<{ dismiss: [] }>();

const isPaused = ref(false);
let remainingMs = toast.durationMs ?? 0;
let startedAt = 0;
let timer = 0;

function resume(): void {
  isPaused.value = false;
  if (toast.durationMs !== null) {
    startedAt = Date.now();
    timer = window.setTimeout(() => emit('dismiss'), remainingMs);
  }
}

/** 带有“撤销”的提示不能暂停计时：服务端的撤销期限不会因此延长 */
function pause(): void {
  if (toast.durationMs !== null && !toast.action) {
    clearTimeout(timer);
    remainingMs -= Date.now() - startedAt;
    isPaused.value = true;
  }
}

function runAction(): void {
  emit('dismiss');
  void toast.action?.run();
}

onMounted(resume);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <li class="toast" :class="`is-${toast.tone}`" role="status" @pointerenter="pause" @pointerleave="isPaused && resume()">
    <BaseIcon v-if="toast.tone === 'success'" name="check-circle" :size="18" />
    <BaseIcon v-else-if="toast.tone === 'danger'" name="warning" :size="18" />
    <div class="text">
      <p>{{ toast.message }}</p>
      <p v-if="toast.detail" class="detail">{{ toast.detail }}</p>
    </div>
    <button v-if="toast.action" class="action" type="button" @click="runAction">{{ toast.action.label }}</button>
    <button class="dismiss" type="button" aria-label="关闭提示" @click="emit('dismiss')"><BaseIcon name="x" :size="14" /></button>
    <!-- 可撤回的剩余时间画成一段航程：纸飞机飞到头，信就真的寄走了 -->
    <span v-if="toast.action && toast.durationMs" class="route" aria-hidden="true">
      <span class="flown" :style="{ animationDuration: `${toast.durationMs}ms` }"><svg class="plane" viewBox="0 0 22 16" width="19" height="14"><path d="M22 8 0 0l5 8z" /><path class="keel" d="M22 8H5L0 16z" /></svg></span>
    </span>
  </li>
</template>

<style scoped>
.toast {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  /* 离场时会脱离文档流，宽度不能随容器收缩，否则文字会突然折行 */
  width: max-content;
  min-width: 240px;
  max-width: min(520px, var(--toast-max-width, 100vw - 32px));
  min-height: 48px;
  padding: 10px 9px 10px 18px;
  overflow: hidden;
  border-radius: 13px;
  background: var(--surface-bubble);
  box-shadow: var(--shadow-overlay);
  color: var(--text-on-bubble);
  font-weight: 560;
  pointer-events: auto;
}

/* 给底部的航线留出位置 */
.toast:has(.route) {
  padding-bottom: 20px;
}

.text {
  flex: 1;
  min-width: 0;
}

.detail {
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: 400;
  opacity: 0.75;
  overflow-wrap: anywhere;
}

.is-success > .icon,
.is-danger > .icon {
  animation: tone-pop var(--duration-spring) 120ms var(--ease-spring) both;
}

@keyframes tone-pop {
  from {
    transform: scale(0) rotate(-90deg);
  }
}

.is-success > .icon {
  color: light-dark(#86e3b0, #14754a);
}

.is-danger > .icon {
  color: light-dark(#ff9b8f, #b3261e);
}

.action {
  flex: none;
  height: 28px;
  padding: 0 11px;
  border-radius: 7px;
  color: var(--accent-on-bubble);
  font-weight: 750;
}

.action:hover,
.dismiss:hover {
  background: light-dark(rgb(255 255 255 / 12%), rgb(0 0 0 / 9%));
}

.dismiss {
  display: grid;
  flex: none;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: 7px;
  opacity: 0.7;
}

.route {
  position: absolute;
  right: 18px;
  bottom: 7px;
  left: 18px;
  height: 14px;
  overflow: hidden;
  background: radial-gradient(circle at 2px 7px, color-mix(in srgb, currentcolor 46%, transparent) 1.2px, transparent 1.7px) 0 0 / 8px 14px repeat-x;
}

/* 飞过的航段整条平移进来，末端就是飞机，只有一次合成层位移 */
.flown {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(var(--accent-on-bubble) 0 0) 0 50% / calc(100% - 16px) 2px no-repeat,
    linear-gradient(var(--surface-bubble) 0 0) 0 0 / calc(100% - 9px) 100% no-repeat;
  animation: route-fly linear both;
}

.plane {
  position: absolute;
  top: 0;
  right: 0;
  fill: #ff4b2b;
}

.keel {
  fill: #c5300f;
}

@keyframes route-fly {
  from {
    transform: translateX(calc(-100% + 19px));
  }

  to {
    transform: none;
  }
}
</style>

<script setup lang="ts">
import { onMounted, useId, useTemplateRef } from 'vue';
import BaseIconButton from './BaseIconButton.vue';

const { width = 460, isDismissible = true } = defineProps<{
  title: string;
  description?: string;
  width?: number;
  /** 为 false 时用户不能自行关闭，只能等条件满足后由外部移除 */
  isDismissible?: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const titleId = useId();

onMounted(() => dialog.value?.showModal());

/** 按下与抬起都在遮罩上才算点击遮罩，避免从输入框拖选文字到外面时误关 */
let isPressedOnBackdrop = false;

function handlePointerDown(event: PointerEvent): void {
  isPressedOnBackdrop = event.target === dialog.value;
}

function handleClick(event: MouseEvent): void {
  if (isPressedOnBackdrop && event.target === dialog.value) {
    requestClose();
  }
}

function requestClose(): void {
  if (isDismissible) {
    emit('close');
  }
}

/** 浏览器规定连按两次 Esc 一定能关闭对话框，不允许关闭时要在按键上就拦下 */
function handleEscape(event: KeyboardEvent): void {
  if (!isDismissible) {
    event.preventDefault();
  }
}
</script>

<template>
  <!-- 原生 dialog 自带焦点约束、Esc 关闭与顶层显示；按键不再冒泡，避免外层的写信窗跟着关闭 -->
  <dialog
    ref="dialog"
    class="dialog"
    :aria-labelledby="titleId"
    :style="{ width: `min(${width}px, calc(100vw - 32px))` }"
    @cancel.prevent="requestClose"
    @keydown.esc.stop="handleEscape"
    @pointerdown="handlePointerDown"
    @click="handleClick"
  >
    <div class="content">
      <header>
        <div>
          <h2 :id="titleId">{{ title }}</h2>
          <p v-if="description">{{ description }}</p>
        </div>
        <BaseIconButton v-if="isDismissible" icon="x" label="关闭" @click="requestClose" />
      </header>
      <slot />
      <footer v-if="$slots.actions"><slot name="actions" /></footer>
    </div>
  </dialog>
</template>

<style scoped>
.dialog {
  max-height: calc(100vh - 48px);
  padding: 0;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius-large);
  background: var(--surface-raised);
  box-shadow: var(--shadow-overlay);
  color: var(--text-primary);
  animation: dialog-appear var(--duration-spring) var(--ease-glide);
}

.dialog::backdrop {
  background: light-dark(rgb(11 18 48 / 42%), rgb(0 0 0 / 58%));
  animation: backdrop-appear var(--duration-normal);
}

.content {
  display: grid;
  gap: 18px;
  padding: 24px 26px;
}

header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

h2 {
  font: 900 23px/1.35 var(--font-display);
}

header p {
  margin-top: 4px;
  color: var(--text-secondary);
}

footer {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  padding-top: 4px;
}

@keyframes dialog-appear {
  from {
    opacity: 0;
    transform: translateY(44px) scale(0.94) rotate(-1deg);
  }
}

@keyframes backdrop-appear {
  from {
    opacity: 0;
  }
}
</style>

<script setup lang="ts">
const isOn = defineModel<boolean>({ required: true });
defineProps<{ label: string; disabled?: boolean }>();
</script>

<template>
  <button
    class="switch"
    type="button"
    role="switch"
    :aria-checked="isOn"
    :aria-label="label"
    :disabled="disabled"
    @click="isOn = !isOn"
  >
    <span class="thumb" />
  </button>
</template>

<style scoped>
.switch {
  position: relative;
  flex: none;
  width: 38px;
  height: 22px;
  border-radius: 11px;
  background: light-dark(#a7b0cc, #4a5273);
  transition: background-color var(--duration-normal);
}

.switch[aria-checked='true'] {
  background: var(--accent);
}

.switch:focus-visible {
  border-radius: 11px;
}

.switch:disabled {
  opacity: 0.5;
}

.thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: light-dark(#ffffff, #f3f5ff);
  box-shadow: 0 1px 2px rgb(0 0 0 / 25%);
  transition:
    transform var(--duration-spring) var(--ease-spring),
    width var(--duration-quick);
}

/* 按住时滑块先被压扁，松手再弹过去 */
.switch:active:not(:disabled) .thumb {
  width: 21px;
}

.switch[aria-checked='true']:active:not(:disabled) .thumb {
  transform: translateX(11px);
}

.switch[aria-checked='true'] .thumb {
  background: light-dark(#ffffff, #0b1230);
  transform: translateX(16px);
}
</style>

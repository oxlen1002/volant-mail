<script setup lang="ts">
import BaseIcon from '../base/BaseIcon.vue';

defineProps<{ isCompact: boolean }>();
</script>

<template>
  <button v-tooltip="{ text: isCompact ? '写信' : '', shortcut: 'C' }" class="compose" :class="{ 'is-compact': isCompact }" type="button" :aria-label="isCompact ? '写信' : undefined">
    <span class="hangar"><BaseIcon class="plane" name="paper-plane-tilt" :size="20" /></span>
    <template v-if="!isCompact">
      <span class="label">写信</span>
      <kbd>C</kbd>
    </template>
  </button>
</template>

<style scoped>
.compose {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  height: 48px;
  margin: 4px 14px 16px;
  padding: 0 14px 0 5px;
  overflow: hidden;
  border-radius: 12px;
  background: #ffffff;
  color: #0b1230;
  font: 900 16.5px/1 var(--font-display);
  letter-spacing: 0.08em;
  transition:
    transform var(--duration-spring) var(--ease-spring),
    box-shadow var(--duration-normal);
}

.compose:hover {
  box-shadow: 0 8px 22px rgb(0 0 0 / 24%);
  transform: translateY(-2px);
}

.compose:active {
  transform: translateY(1px) scale(0.98);
  transition-duration: 80ms;
}

.compose:focus-visible {
  border-radius: 12px;
  box-shadow:
    0 0 0 2px var(--surface-sidebar),
    0 0 0 4px #ffffff;
}

/* 机库：纸飞机停在这里，指针移上来就起飞，再从另一侧飞回 */
.hangar {
  display: grid;
  flex: none;
  width: 38px;
  height: 38px;
  overflow: hidden;
  place-items: center;
  border-radius: 9px;
  background: var(--livery-stripe-first);
  color: #10142b;
  transition: background-color var(--duration-slow);
}

.compose:hover .plane {
  animation: plane-circuit 680ms var(--ease-in-out);
}

.label {
  flex: 1;
}

kbd {
  color: rgb(11 18 48 / 55%);
  font: 600 13px/1 var(--font-postal);
}

.is-compact {
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-inline: auto;
  padding: 0;
}

.is-compact .hangar {
  width: 100%;
  height: 100%;
}

@keyframes plane-circuit {
  45% {
    transform: translate(34px, -34px);
  }

  45.1% {
    transform: translate(-34px, 34px);
  }
}
</style>

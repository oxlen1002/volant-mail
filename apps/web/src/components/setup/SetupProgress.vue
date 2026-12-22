<script setup lang="ts">
import type { SetupStep } from '@volant/shared/contracts';
import type { SetupStepStatus } from '../../composables/use-account-setup.ts';
import BaseIcon from '../base/BaseIcon.vue';

defineProps<{ steps: Record<SetupStep, SetupStepStatus> }>();

const STEP_LABELS: ReadonlyArray<{ step: SetupStep; label: string }> = [
  { step: 'imap', label: '登录收信服务器' },
  { step: 'folders', label: '读取文件夹' },
  { step: 'smtp', label: '验证发信' },
];
const STATUS_LABELS: Record<SetupStepStatus, string> = { waiting: '等待', running: '进行中', done: '完成', failed: '失败', skipped: '已跳过' };
</script>

<template>
  <ol class="progress" aria-live="polite">
    <li v-for="{ step, label } in STEP_LABELS" :key="step" :class="`is-${steps[step]}`">
      <span class="marker">
        <BaseIcon v-if="steps[step] === 'running'" class="plane" name="paper-plane-tilt" :size="16" />
        <BaseIcon v-else-if="steps[step] === 'done'" name="check" :size="13" />
        <BaseIcon v-else-if="steps[step] === 'failed'" name="x" :size="13" />
        <BaseIcon v-else-if="steps[step] === 'skipped'" name="minus" :size="13" />
      </span>
      {{ label }}<span class="visually-hidden">：{{ STATUS_LABELS[steps[step]] }}</span>
    </li>
  </ol>
</template>

<style scoped>
/* 三个经停点连成一段航程，纸飞机停在正在进行的一站 */
.progress {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
}

li {
  position: relative;
  display: grid;
  gap: 8px;
  justify-items: center;
  color: var(--text-tertiary);
  font-size: 13px;
  text-align: center;
}

li + li::before {
  position: absolute;
  top: 13px;
  right: calc(50% + 20px);
  left: calc(-50% + 20px);
  height: 3px;
  background: radial-gradient(circle at 1.5px 1.5px, var(--line) 1.5px, transparent 1.8px) 0 0 / 9px 3px repeat-x;
  content: '';
}

li + li:is(.is-running, .is-done, .is-failed, .is-skipped)::before {
  background-image: radial-gradient(circle at 1.5px 1.5px, var(--accent) 1.5px, transparent 1.8px);
}

.marker {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border-radius: 50%;
  box-shadow: inset 0 0 0 2px var(--line);
  transition:
    background-color var(--duration-normal),
    color var(--duration-normal);
}

.is-running,
.is-done {
  color: var(--text-primary);
}

.is-running .marker {
  background: var(--accent-wash);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--accent) 16%, transparent);
  color: var(--accent);
}

.plane {
  animation: plane-hover 520ms ease-in-out infinite alternate;
}

@keyframes plane-hover {
  from {
    transform: translate(-2px, 2px);
  }

  to {
    transform: translate(2px, -3px);
  }
}

.is-done .marker {
  background: var(--accent);
  box-shadow: none;
  color: var(--text-on-accent);
  animation: marker-land var(--duration-spring) var(--ease-spring);
}

@keyframes marker-land {
  from {
    transform: scale(0.4);
  }
}

.is-failed {
  color: var(--danger);
}

.is-failed .marker {
  background: var(--danger);
  box-shadow: none;
  color: light-dark(#ffffff, #0b1230);
}
</style>

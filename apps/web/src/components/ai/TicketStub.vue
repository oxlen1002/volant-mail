<script setup lang="ts">
import type { SummaryTask } from '@volant/shared/ai';
import TypingCursor from '../motion/TypingCursor.vue';

/** 登机牌的副联：需要收信人做的事，期限写得像登机时间一样醒目 */
defineProps<{
  tasks: readonly SummaryTask[];
  /** 光标停在最后一项上 */
  isTyping: boolean;
  /** 没有待办时盖的章；总结写完之前还不能下结论，为空 */
  stamp: { text: string; isAlert: boolean } | null;
}>();
</script>

<template>
  <aside class="stub">
    <h3>待办</h3>
    <TransitionGroup v-if="tasks.length > 0" name="task" tag="ul" appear>
      <li v-for="({ text, due }, index) in tasks" :key="index">
        <span class="action">{{ text }}</span>
        <span v-if="due" class="due">{{ due }}</span>
        <TypingCursor v-if="isTyping && index === tasks.length - 1" />
      </li>
    </TransitionGroup>
    <p v-else-if="stamp" class="stamp" :class="{ 'is-alert': stamp.isAlert }">{{ stamp.text }}</p>
  </aside>
</template>

<style scoped>
.stub {
  position: relative;
  padding: 16px 20px 18px 22px;
  background: var(--ticket-stub-paper);
}

/* 撕开线 */
.stub::before {
  position: absolute;
  inset: 12px auto 12px -1px;
  width: 2px;
  background: repeating-linear-gradient(var(--line) 0 5px, transparent 5px 11px);
  content: '';
}

h3 {
  color: var(--text-tertiary);
  font-size: 13px;
  font-weight: 560;
}

ul {
  display: grid;
  gap: 13px;
  margin-top: 8px;
}

.action {
  font-size: 14.5px;
  font-weight: 650;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.due {
  display: block;
  margin-top: 1px;
  color: var(--signal-text);
  font: 700 17px/1.4 var(--font-postal);
  overflow-wrap: anywhere;
}

.task-enter-active {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-spring) var(--ease-spring);
}

.task-enter-from {
  opacity: 0;
  transform: translateX(22px);
}

/* 橡皮章：重重落下，再弹回纸面 */
.stamp {
  width: fit-content;
  margin: 18px auto 0;
  padding: 5px 15px;
  border: 3px double currentcolor;
  border-radius: var(--radius-small);
  color: light-dark(#1b2a63, #b7c4f2);
  font: 800 19px/1.4 var(--font-display);
  letter-spacing: 0.1em;
  rotate: -9deg;
  animation: stamp-press 420ms 140ms var(--ease-stamp) both;
}

.stamp.is-alert {
  color: var(--danger);
}

@keyframes stamp-press {
  from {
    opacity: 0;
    transform: scale(2.4);
  }

  45% {
    opacity: 1;
  }
}

@container reader (max-width: 640px) {
  .stub {
    padding: 14px 20px 18px;
  }

  .stub::before {
    inset: -1px 14px auto;
    width: auto;
    height: 2px;
    background: repeating-linear-gradient(90deg, var(--line) 0 5px, transparent 5px 11px);
  }

  .stamp {
    margin-top: 6px;
  }
}
</style>

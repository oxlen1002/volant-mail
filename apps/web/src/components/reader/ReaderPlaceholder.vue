<script setup lang="ts">
import { useComposerStore } from '../../stores/composer-store.ts';
import { useFolderStore } from '../../stores/folder-store.ts';
import FlightIllustration from '../brand/FlightIllustration.vue';
import RollingNumber from '../motion/RollingNumber.vue';
import RouteBoard from './RouteBoard.vue';

const composer = useComposerStore();
const folders = useFolderStore();
</script>

<template>
  <div class="placeholder">
    <div class="stage">
      <FlightIllustration class="flight" :width="296" />
      <h2>
        <template v-if="folders.inboxUnreadCount > 0"><RollingNumber :value="folders.inboxUnreadCount" /> 封信<br />正在等你</template>
        <template v-else>信都读完了<br />一路顺风</template>
      </h2>
      <RouteBoard />
      <p class="hints">
        <span><kbd>J</kbd><kbd>K</kbd> 上下切换</span>
        <button type="button" @click="composer.openNew()"><kbd>C</kbd> 写一封新的</button>
      </p>
    </div>
  </div>
</template>

<style scoped>
.placeholder {
  display: grid;
  height: 100%;
  padding: 32px 40px;
  overflow: hidden auto;
  place-items: center;
}

.stage {
  position: relative;
  display: grid;
  gap: 26px;
  width: min(100%, 580px);
}

/* 飞机从标题背后绕出来，停在标题的右上方 */
.flight {
  position: absolute;
  top: -22px;
  right: -6px;
}

h2 {
  position: relative;
  font: 900 clamp(38px, 7cqi, 58px)/1.16 var(--font-display);
  letter-spacing: 0.01em;
  animation: headline-rise 620ms var(--ease-out) both;
}

h2 .rolling-number {
  color: var(--signal-text);
}

.board {
  animation: headline-rise 620ms 90ms var(--ease-out) both;
}

.hints {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 22px;
  color: var(--text-tertiary);
  font-size: 13px;
  animation: headline-rise 620ms 180ms var(--ease-out) both;
}

.hints span,
.hints button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.hints button:hover {
  color: var(--accent);
}

kbd {
  min-width: 22px;
  height: 22px;
  border: 1px solid var(--line);
  border-bottom-width: 2px;
  border-radius: 5px;
  font: 600 11.5px/19px var(--font-ui);
  text-align: center;
}

@keyframes headline-rise {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}

@container reader (max-width: 560px) {
  .placeholder {
    padding-inline: 22px;
  }

  .flight {
    opacity: 0.5;
  }
}
</style>

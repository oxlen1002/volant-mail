<script setup lang="ts">
import { getAiService, type AiServiceId } from '@volant/shared/ai';
import { computed, useId } from 'vue';
import { AI_SERVICE_LIVERIES } from '../../constants/ai-service-liveries.ts';

/** AI 服务的标识：一片涂装过的机尾，写着两字代号 */
const { serviceId, width = 56 } = defineProps<{ serviceId: AiServiceId; width?: number }>();

const CANVAS = { width: 72, height: 58 } as const;
/** 前缘弯、后缘直，与全局的前倾角度一致 */
const OUTLINE = 'M1 57C12 56 16 50 20 41L35 8Q37.5 2 44 2H64.5Q70.5 2 69 8L58 45Q56 53 63 57Z';

const clipId = useId();
const livery = computed(() => AI_SERVICE_LIVERIES[serviceId]);
</script>

<template>
  <svg
    class="fin"
    :viewBox="`0 0 ${CANVAS.width} ${CANVAS.height}`"
    :width="width"
    :height="Math.round((width * CANVAS.height) / CANVAS.width)"
    role="img"
    :aria-label="getAiService(serviceId).name"
  >
    <clipPath :id="clipId"><path :d="OUTLINE" /></clipPath>
    <g :clip-path="`url(#${clipId})`">
      <rect :width="CANVAS.width" :height="CANVAS.height" :fill="livery.body" />
      <path d="M50 58 68 0H72V58Z" :fill="livery.stripe" />
      <path d="M45 58 63 0H66L48 58Z" fill="#ffffff" />
    </g>
    <text x="33" y="50" fill="#ffffff">{{ livery.code }}</text>
  </svg>
</template>

<style scoped>
.fin {
  display: block;
  flex: none;
  overflow: visible;
}

text {
  font: italic 700 17px var(--font-postal);
  text-anchor: middle;
  user-select: none;
}
</style>

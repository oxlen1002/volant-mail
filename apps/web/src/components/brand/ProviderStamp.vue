<script setup lang="ts">
import { getProvider, type ProviderId } from '@volant/shared/providers';
import { computed } from 'vue';
import { STAMP_DESIGNS } from '../../constants/stamp-designs.ts';
import { FULL_STAMP, MINI_STAMP } from '../../constants/stamp-formats.ts';

const { providerId, variant = 'mini', width } = defineProps<{
  providerId: ProviderId;
  variant?: 'full' | 'mini';
  width: number;
}>();

const design = computed(() => STAMP_DESIGNS[providerId]);
const provider = computed(() => getProvider(providerId));
const canvas = computed(() => (variant === 'full' ? FULL_STAMP : MINI_STAMP));
const height = computed(() => Math.round((width * canvas.value.height) / canvas.value.width));

const NAME_FONT_SIZE = 13.5;
const NAME_MAX_WIDTH = 106;
/** 名称长短相差很大，按估算宽度缩小字号，避免顶到边框；汉字占一个字宽，其他字符约占一半多 */
const nameFontSize = computed(() => {
  const widthInEm = [...provider.value.name].reduce((total, character) => total + (/\p{Script=Han}/u.test(character) ? 1 : 0.57), 0);
  return Math.min(NAME_FONT_SIZE, NAME_MAX_WIDTH / widthInEm);
});
</script>

<template>
  <svg
    class="stamp"
    :class="`is-${variant}`"
    :viewBox="`0 0 ${canvas.width} ${canvas.height}`"
    :width="width"
    :height="height"
    role="img"
    :aria-label="provider.name"
  >
    <template v-if="variant === 'full'">
      <path class="paper" :d="FULL_STAMP.outline" />
      <rect x="11" y="11" width="122" height="146" :fill="design.background" />
      <rect x="14.5" y="14.5" width="115" height="139" fill="none" :stroke="design.ink" stroke-opacity="0.35" stroke-width="0.8" />
      <text class="inscription" x="21" y="31" :fill="design.ink">{{ design.inscription }}</text>
      <!-- 图案来自项目内的静态常量 -->
      <svg x="33" y="35" width="78" height="78" viewBox="0 0 48 48" v-html="design.artwork" />
      <text class="name" x="72" y="131" :fill="design.ink" :style="{ fontSize: `${nameFontSize}px` }">{{ provider.name }}</text>
      <text class="badge" x="72" y="145.5" :fill="design.ink">{{ provider.credentialBadge }}</text>
    </template>
    <template v-else>
      <path class="paper" :d="MINI_STAMP.outline" />
      <rect x="4.5" y="4.5" width="39" height="47" :fill="design.background" />
      <svg x="7" y="11" width="34" height="34" viewBox="0 0 48 48" v-html="design.artwork" />
    </template>
  </svg>
</template>

<style scoped>
.stamp {
  display: block;
  flex: none;
  overflow: visible;
}

.paper {
  fill: #fdfdff;
}

.is-mini {
  filter: drop-shadow(0 0.5px 0.8px rgb(11 18 48 / 42%));
}

text {
  user-select: none;
}

.inscription {
  font: 600 9.5px var(--font-postal);
  letter-spacing: 0.09em;
}

.name {
  font-family: var(--font-display);
  font-weight: 700;
  text-anchor: middle;
}

.badge {
  font: 400 9.6px var(--font-ui);
  opacity: 0.82;
  text-anchor: middle;
}
</style>

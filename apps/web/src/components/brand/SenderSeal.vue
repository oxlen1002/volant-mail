<script setup lang="ts">
import { computed } from 'vue';
import { hashText } from '../../utils/text-hash.ts';

/** 发件人的色块头像。同一地址永远是同一种颜色与纹样，扫一眼列表就能认出熟人 */
const { name, address, size = 36 } = defineProps<{ name: string; address: string; size?: number }>();

const CJK_CHARACTER = /\p{Script=Han}/u;
/** 都足够深，压得住白字 */
const COLORS = ['#2447c9', '#0d6e55', '#b63d0b', '#8d2a80', '#0b6a8e', '#80590a', '#a5213b', '#3d4a6b'] as const;
/** 取自信号旗的几何分割：半幅、斜带、底边、圆 */
const PATTERNS = [
  'linear-gradient(135deg, rgb(255 255 255 / 20%) 50%, transparent 50.5%)',
  'linear-gradient(118deg, transparent 36%, rgb(255 255 255 / 20%) 36.5% 64%, transparent 64.5%)',
  'linear-gradient(0deg, rgb(0 0 0 / 22%) 34%, transparent 34.5%)',
  'radial-gradient(circle at 100% 0, rgb(255 255 255 / 22%) 54%, transparent 55%)',
] as const;

const character = computed(() => {
  const label = (name || address).trim().replace(/^["'“‘(（【[]+/, '');
  const chineseCharacter = CJK_CHARACTER.exec(label)?.[0];
  return chineseCharacter ?? (Array.from(label)[0] ?? '@').toUpperCase();
});
const appearance = computed(() => {
  const hash = hashText(address.toLowerCase());
  return {
    backgroundColor: COLORS[hash % COLORS.length],
    backgroundImage: PATTERNS[Math.floor(hash / COLORS.length) % PATTERNS.length],
  };
});
</script>

<template>
  <span class="seal" aria-hidden="true" :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.48}px`, ...appearance }">{{ character }}</span>
</template>

<style scoped>
.seal {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 26%;
  color: #ffffff;
  font-family: var(--font-display);
  font-weight: 800;
  line-height: 1;
  user-select: none;
}
</style>

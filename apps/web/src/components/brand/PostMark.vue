<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import { computed, useId } from 'vue';
import { hashText } from '../../utils/text-hash.ts';

/**
 * 邮戳：上弧是发件域名，中间是投递日期与时间。
 * 域名取自真实的发件地址而不是显示名称，冒名邮件会在这里露出破绽。
 */
const { domain, timestamp, caption = PRODUCT_NAME, size = 104, hasWaves = true } = defineProps<{
  domain: string;
  timestamp: number;
  caption?: string;
  size?: number;
  hasWaves?: boolean;
}>();

const idPrefix = useId();
const MAX_DOMAIN_LENGTH = 24;
const WAVE_COUNT = 5;

/** 过长的域名保留末尾：真正决定归属的是主域名 */
const domainText = computed(() => {
  const normalizedDomain = domain.toUpperCase();
  return normalizedDomain.length > MAX_DOMAIN_LENGTH ? `…${normalizedDomain.slice(1 - MAX_DOMAIN_LENGTH)}` : normalizedDomain;
});
const letterSpacing = computed(() => Math.max(0.4, 3.4 - domainText.value.length * 0.13));
/** 两三个汉字要拉开才撑得住下弧，英文名则收紧一些 */
const captionSpacing = computed(() => Math.max(1.8, 6 - caption.length * 0.5));
const domainFontSize = computed(() => (domainText.value.length > 17 ? 8.8 : 10.4));

const dateParts = computed(() => {
  const date = new Date(timestamp);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return {
    date: `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
});

/** 每封信的倾斜角度略有不同，像人手盖上去的 */
const rotation = computed(() => (hashText(`${domain}${timestamp}`) % 19) - 13);
const waves = Array.from({ length: WAVE_COUNT }, (_, index) => {
  const y = 34 + index * 13;
  return `M-84 ${y}q8 -7 16 0t16 0t16 0t16 0t16 0`;
});
</script>

<template>
  <svg
    class="postmark"
    :viewBox="hasWaves ? '-86 0 206 120' : '0 0 120 120'"
    :width="hasWaves ? (size * 206) / 120 : size"
    :height="size"
    role="img"
    :aria-label="`邮戳：${domain}，${dateParts.date} ${dateParts.time}`"
  >
    <defs>
      <path :id="`${idPrefix}-upper`" d="M16.5 60a43.5 43.5 0 0 1 87 0" />
      <path :id="`${idPrefix}-lower`" d="M11.5 60a48.5 48.5 0 0 0 97 0" />
      <!-- 轻微的墨迹不均匀，去掉电脑绘图的生硬感 -->
      <filter :id="`${idPrefix}-ink`" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.3" />
      </filter>
    </defs>
    <g :filter="`url(#${idPrefix}-ink)`" :transform="`rotate(${rotation} 60 60)`">
      <g v-if="hasWaves" class="lines"><path v-for="wave in waves" :key="wave" :d="wave" /></g>
      <g class="lines">
        <circle cx="60" cy="60" r="56" stroke-width="2.2" />
        <circle cx="60" cy="60" r="36.5" stroke-width="1.1" />
        <path d="M24.5 51.5h71M24.5 69h71" stroke-width="1.1" />
      </g>
      <text class="domain" :style="{ letterSpacing: `${letterSpacing}px`, fontSize: `${domainFontSize}px` }">
        <textPath :href="`#${idPrefix}-upper`" startOffset="50%">{{ domainText }}</textPath>
      </text>
      <text class="caption" :style="{ letterSpacing: `${captionSpacing}px` }"><textPath :href="`#${idPrefix}-lower`" startOffset="50%">{{ caption }}</textPath></text>
      <text class="date" x="60" y="65">{{ dateParts.date }}</text>
      <text class="time" x="60" y="82.5">{{ dateParts.time }}</text>
      <circle class="dot" cx="60" cy="41.5" r="2.2" />
    </g>
  </svg>
</template>

<style scoped>
.postmark {
  display: block;
  overflow: visible;
  color: light-dark(#1b2a63, #b7c4f2);
}

.lines {
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.7;
}

text {
  fill: currentcolor;
  font-family: var(--font-postal);
  text-anchor: middle;
  user-select: none;
}

.domain {
  font-weight: 600;
}

.caption {
  font-size: 10px;
  text-transform: uppercase;
}

.date {
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.3px;
}

.time {
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 1px;
}

.dot {
  fill: currentcolor;
}
</style>

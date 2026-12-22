<script setup lang="ts">
import type { AccountDto } from '@volant/shared/contracts';
import { extractDomain } from '@volant/shared/providers';
import { nextTick, shallowRef, useId, useTemplateRef, watch } from 'vue';
import { getLandmark, measureLandmark } from '../../composables/use-landmark.ts';
import { playOnce, readEasing, useMotion } from '../../composables/use-motion.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useComposerStore } from '../../stores/composer-store.ts';
import { getDisplayName } from '../../utils/mail-address.ts';
import PostmarkedStamp from '../brand/PostmarkedStamp.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';

/**
 * 寄出一封信：信纸装进信封，合上封口，翻到正面，沿航线飞进侧栏的“已发送”。
 * 全程浮在界面之上、不拦截操作；真正的发送由后台进行，与动画互不等待。
 */

interface Departure {
  account: AccountDto;
  recipientName: string;
  subject: string;
  sealedAt: number;
  /** 飞行航线，以窗口左上角为原点 */
  route: string;
}

const FLIGHT_MS = 640;
const FLIGHT_EASING = 'cubic-bezier(0.62, 0, 0.78, 0.34)';
/** 飞抵“已发送”时缩到差不多一枚图标的大小 */
const ARRIVAL_SCALE = 0.07;
const SENT_LANDMARK = 'view-sent';

const accounts = useAccountStore();
const composer = useComposerStore();
const { isMotionReduced } = useMotion();

const departure = shallowRef<Departure | null>(null);
const idPrefix = useId();
const traveler = useTemplateRef<HTMLElement>('traveler');
const envelope = useTemplateRef<HTMLElement>('envelope');
const letter = useTemplateRef<HTMLElement>('letter');
const flap = useTemplateRef<HTMLElement>('flap');
const trail = useTemplateRef<SVGPathElement>('trail');
const trailReveal = useTemplateRef<SVGPathElement>('trailReveal');

/** 侧栏收起时没有“已发送”可以飞去，就从右上角飞出窗口 */
function planRoute(origin: DOMRect): string {
  const start = { x: origin.left + origin.width / 2, y: Math.min(origin.top + origin.height / 2, innerHeight - 130) };
  const landing = measureLandmark(SENT_LANDMARK);
  const end = landing ? { x: landing.left + landing.width / 2, y: landing.top + landing.height / 2 } : { x: innerWidth + 80, y: -60 };
  const control = { x: (start.x + end.x) / 2, y: Math.max(24, Math.min(start.y, end.y) - 150) };
  return `M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}`;
}

async function play(): Promise<void> {
  await nextTick();
  const easeOut = readEasing('--ease-out');
  await playOnce(envelope.value, { opacity: [0, 1], transform: ['scale(1.24)', 'none'] }, { duration: 160, easing: easeOut });
  await playOnce(letter.value, { transform: ['translateY(-62%)', 'translateY(0)'] }, { duration: 240, easing: 'cubic-bezier(0.5, 0, 0.6, 1)', fill: 'forwards' });
  // 掀开的封口在信纸后面，合上时才翻到最前
  await playOnce(flap.value, { transform: ['rotateX(180deg)', 'rotateX(0)'], zIndex: [3, 3] }, { duration: 200, easing: 'ease-in-out', fill: 'forwards' });
  await playOnce(envelope.value, { transform: ['rotateY(0)', 'rotateY(180deg)'] }, { duration: 300, easing: readEasing('--ease-in-out'), fill: 'forwards' });

  const flight = { duration: FLIGHT_MS, easing: FLIGHT_EASING, fill: 'forwards' } as const;
  await Promise.all([
    playOnce(traveler.value, { offsetDistance: ['0%', '100%'] }, flight),
    playOnce(envelope.value, { transform: ['rotateY(180deg)', `rotateY(180deg) rotate(16deg) scale(${ARRIVAL_SCALE})`] }, flight),
    playOnce(trailReveal.value, { strokeDashoffset: [1, 0] }, flight),
  ]);
  void playOnce(getLandmark(SENT_LANDMARK), { transform: ['scale(1)', 'scale(1.7) rotate(-14deg)', 'none'] }, { duration: 560, easing: readEasing('--ease-spring') });
  await playOnce(trail.value, { opacity: [1, 0] }, { duration: 240, fill: 'forwards' });
}

// 必须同步测量：下一次渲染写信窗就已经卸载了
watch(
  () => composer.dispatch,
  (dispatch) => {
    const origin = dispatch && measureLandmark(dispatch.origin);
    const account = dispatch && accounts.accountById.get(dispatch.draft.accountId);
    if (!dispatch || !origin || !account || isMotionReduced.value) {
      composer.finishDispatch();
      return;
    }
    const { subject, to } = dispatch.draft;
    const currentDeparture: Departure = {
      account,
      recipientName: to.map(getDisplayName).join('、'),
      subject: subject.trim() || '（无主题）',
      sealedAt: Date.now(),
      route: planRoute(origin),
    };
    departure.value = currentDeparture;
    void play().finally(() => {
      // 连续寄出两封时，前一封播完不能把后一封也收走
      if (departure.value === currentDeparture) {
        departure.value = null;
        composer.finishDispatch();
      }
    });
  },
  { flush: 'sync' },
);
</script>

<template>
  <div v-if="departure" :key="departure.sealedAt" class="dispatch" aria-hidden="true">
    <svg class="sky">
      <mask :id="`${idPrefix}-trail`" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
        <path ref="trailReveal" class="trail-reveal" :d="departure.route" pathLength="1" />
      </mask>
      <path ref="trail" class="trail" :d="departure.route" :mask="`url(#${idPrefix}-trail)`" />
    </svg>
    <div ref="traveler" class="traveler" :style="{ offsetPath: `path('${departure.route}')` }">
      <div ref="envelope" class="envelope">
        <div class="face is-back">
          <div class="lining" />
          <div ref="letter" class="letter"><span v-for="line in 5" :key="line" /></div>
          <div class="pocket" />
          <div ref="flap" class="flap" />
        </div>
        <div class="face is-front">
          <AirmailStripe class="edge" />
          <p class="address"><strong class="truncate">{{ departure.recipientName }}</strong><span class="truncate">{{ departure.subject }}</span></p>
          <PostmarkedStamp class="postage" :postmark="{ domain: extractDomain(departure.account.email), timestamp: departure.sealedAt, size: 62 }">
            <ProviderStamp :provider-id="departure.account.providerId" :width="38" />
          </PostmarkedStamp>
          <AirmailStripe class="edge" />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dispatch {
  position: fixed;
  inset: 0;
  z-index: 35;
  overflow: hidden;
  pointer-events: none;
}

.sky {
  position: absolute;
  width: 100%;
  height: 100%;
}

.trail {
  fill: none;
  stroke: var(--signal);
  stroke-dasharray: 1 10;
  stroke-linecap: round;
  stroke-width: 3.5;
}

.trail-reveal {
  fill: none;
  stroke: #ffffff;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  stroke-width: 14;
}

.traveler {
  position: absolute;
  top: 0;
  left: 0;
  width: 320px;
  height: 196px;
  offset-rotate: 0deg;
  perspective: 1200px;
}

.envelope {
  position: absolute;
  inset: 0;
  transform-style: preserve-3d;
}

.face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
}

/* 信封始终是白纸，不随深色模式变暗 */
.is-back {
  color-scheme: only light;
}

.lining {
  position: absolute;
  inset: 0;
  border-radius: 10px;
  background: repeating-linear-gradient(104deg, #c9d3f5 0 5px, #dbe2fa 5px 10px);
  box-shadow: 0 22px 50px rgb(11 18 48 / 34%);
}

.letter {
  position: absolute;
  inset: 12px 16px 14px;
  z-index: 1;
  display: grid;
  gap: 11px;
  align-content: start;
  padding: 18px 20px;
  border-radius: 4px;
  background: #ffffff;
  box-shadow: 0 0 0 1px rgb(11 18 48 / 8%);
  transform: translateY(-62%);
}

.letter span {
  height: 6px;
  border-radius: 3px;
  background: #d5dbee;
}

.letter span:first-child {
  width: 42%;
  background: #97a3cc;
}

.letter span:last-child {
  width: 64%;
}

.pocket {
  position: absolute;
  inset: 0;
  z-index: 2;
  border-radius: 10px;
  background: linear-gradient(#ffffff, #eef1fb);
  clip-path: polygon(0 0, 50% 58%, 100% 0, 100% 100%, 0 100%);
}

.flap {
  position: absolute;
  inset: 0 0 34%;
  background: linear-gradient(#f6f8ff, #dfe5f7);
  clip-path: polygon(0 0, 100% 0, 50% 100%);
  transform: rotateX(180deg);
  transform-origin: 50% 0;
}

.is-front {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  overflow: hidden;
  border-radius: 10px;
  background: #ffffff;
  color: #0b1230;
  color-scheme: only light;
  transform: rotateY(180deg);
}

.edge {
  --stripe-first: #f0401f;
  --stripe-second: #1534d1;
  --stripe-height: 9px;
}

.address {
  display: grid;
  gap: 5px;
  width: 190px;
  margin: 52px 0 0 24px;
}

.address strong {
  font: 850 20px/1.3 var(--font-display);
}

.address span {
  color: #5a6283;
  font-size: 13px;
}

.postage {
  --postmark-top: 2px;
  --postmark-right: 22px;

  position: absolute;
  top: 22px;
  right: 20px;
}
</style>

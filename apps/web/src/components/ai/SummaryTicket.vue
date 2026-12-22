<script setup lang="ts">
import { formatSummaryAsText, parseSummary } from '@volant/shared/ai';
import { computed } from 'vue';
import { useAiActions } from '../../composables/use-ai-actions.ts';
import { useTypedText } from '../../composables/use-typed-text.ts';
import { isSummaryBusy, type SummarySession, useSummaryStore } from '../../stores/summary-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';
import FlightRoute from '../motion/FlightRoute.vue';
import SmoothHeight from '../motion/SmoothHeight.vue';
import TypingCursor from '../motion/TypingCursor.vue';
import AiFailureNotice from './AiFailureNotice.vue';
import TicketStub from './TicketStub.vue';

/** AI 总结，做成一张现场打印的登机牌：主联是信里说了什么，副联是要你做什么 */
const SKELETON_LINES = 3;

const { messageId, session, conversationCount } = defineProps<{
  messageId: number;
  session: SummarySession;
  /** 往来邮件的数量。模型开口之前，先用它告诉用户正在读多少封 */
  conversationCount: number;
}>();

const summaries = useSummaryStore();
const toasts = useToastStore();
const { summarize } = useAiActions();

const typedText = useTypedText(() => session.text);
const content = computed(() => parseSummary(typedText.value));
const isBusy = computed(() => isSummaryBusy(session));
/** 逐字写出比模型略晚，要等最后一个字落下才算写完 */
const isTyping = computed(() => isBusy.value || typedText.value.length < session.text.length);
const typingPart = computed(() => (isTyping.value ? content.value.lastPart : null));
const isReading = computed(() => isBusy.value && content.value.lastPart === null);
const stamp = computed(() => {
  if (session.phase !== 'completed' || isTyping.value) {
    return null;
  }
  return content.value.warning ? { text: '先核实', isAlert: true } : { text: '没有待办', isAlert: false };
});

const messageCount = computed(() => session.messageCount || conversationCount);
const readingText = computed(() => (messageCount.value > 1 ? `正在读这 ${messageCount.value} 封往来` : '正在读这封信'));
const statusText = computed(() => {
  if (isBusy.value) {
    return '正在生成总结';
  }
  return session.phase === 'completed' ? '总结已完成' : '';
});

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(formatSummaryAsText(content.value));
    toasts.success('已复制总结');
  } catch {
    toasts.danger('没能复制，请选中文字后手动复制');
  }
}
</script>

<template>
  <section class="ticket" aria-label="AI 总结" :aria-busy="isBusy">
    <div class="paper">
      <header class="livery-surface">
        <div class="heading">
          <BaseIcon name="sparkle" :size="19" />
          <h2>AI 总结</h2>
          <span v-if="messageCount > 1" class="scope">往来 {{ messageCount }} 封</span>
          <span class="route"><Transition name="route"><FlightRoute v-if="isBusy" :label="statusText" /></Transition></span>
        </div>
        <div class="actions">
          <BaseIconButton v-if="isBusy" icon="stop-fill" label="停止" @click="summaries.stop(messageId)" />
          <template v-else>
            <BaseIconButton v-if="content.headline" icon="copy-simple" label="复制总结" @click="copy" />
            <BaseIconButton icon="arrows-clockwise" label="重新生成" @click="summarize({ isRefresh: true })" />
          </template>
          <BaseIconButton icon="x" label="收起" shortcut="M" @click="summaries.dismiss(messageId)" />
        </div>
      </header>

      <SmoothHeight is-initially-open>
        <Transition name="warning">
          <p v-if="content.warning" class="warning"><BaseIcon name="shield-warning" :size="22" /><span>{{ content.warning }}<TypingCursor v-if="typingPart === 'warning'" /></span></p>
        </Transition>
        <div v-if="isReading || content.headline" class="coupons">
          <div class="main">
            <template v-if="isReading">
              <p class="headline is-reading">{{ readingText }}</p>
              <ul class="skeleton" aria-hidden="true"><li v-for="index in SKELETON_LINES" :key="index"><span /></li></ul>
            </template>
            <template v-else>
              <p class="headline">{{ content.headline }}<TypingCursor v-if="typingPart === 'headline'" /></p>
              <ul v-if="content.points.length > 0">
                <li v-for="(point, index) in content.points" :key="index">{{ point }}<TypingCursor v-if="typingPart === 'point' && index === content.points.length - 1" /></li>
              </ul>
            </template>
            <p v-if="!isBusy && session.model" class="source">
              <template v-if="session.phase === 'stopped'">已停止，内容可能不完整。</template>
              <template v-if="session.isTruncated">内容较长，只读了较新的部分。</template>
              由 {{ session.serviceName }} · {{ session.model }} 生成，可能有误，请以原文为准
            </p>
          </div>
          <TicketStub :tasks="content.tasks" :is-typing="typingPart === 'task'" :stamp="stamp" />
        </div>
        <p v-else-if="session.phase === 'stopped'" class="notice">已停止，还没有写出内容</p>
        <AiFailureNotice v-if="session.failure" class="notice" :failure="session.failure" @retry="summarize({ isRefresh: true })" />
      </SmoothHeight>
      <!-- 打印头：总是贴着纸的下沿，写完就收起 -->
      <AirmailStripe class="print-head" :class="{ 'is-idle': !isTyping }" is-flowing />
    </div>
    <p class="visually-hidden" role="status">{{ statusText }}</p>
  </section>
</template>

<style scoped>
.ticket {
  --ticket-paper: color-mix(in oklab, var(--livery-body) 5%, var(--surface-raised));
  --ticket-stub-paper: color-mix(in oklab, var(--livery-body) 11%, var(--surface-raised));
  --stub-width: 236px;
  --notch-radius: 9px;

  filter: drop-shadow(0 0 1px light-dark(rgb(11 18 48 / 34%), rgb(214 222 255 / 30%))) drop-shadow(0 7px 8px light-dark(rgb(11 18 48 / 13%), rgb(0 0 0 / 42%)));
}

/* 主联与副联交界处，上下各咬掉一个半圆 */
.paper {
  overflow: hidden;
  border-radius: var(--radius-large);
  background: var(--ticket-paper);
  mask:
    radial-gradient(circle var(--notch-radius) at calc(100% - var(--stub-width)) 0, transparent 96%, #000000),
    radial-gradient(circle var(--notch-radius) at calc(100% - var(--stub-width)) 100%, transparent 96%, #000000);
  mask-composite: intersect;
}

header,
.coupons {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--stub-width);
}

header {
  position: relative;
  align-items: center;
  height: 46px;
  overflow: hidden;
  background: var(--surface-sidebar);
  isolation: isolate;
}

/* 副联上方换一段更深的机身色，用两道饰带斜着隔开 */
header::before {
  position: absolute;
  inset: 0 -30px 0 auto;
  z-index: -1;
  width: calc(var(--stub-width) + 38px);
  background: linear-gradient(90deg, var(--livery-stripe-first) 0 11px, var(--livery-stripe-second) 11px 18px, color-mix(in oklab, var(--surface-sidebar) 78%, #000000) 18px);
  content: '';
  transform: skewX(var(--slant));
  animation: stub-sweep var(--duration-spring) 120ms var(--ease-glide) both;
}

@keyframes stub-sweep {
  from {
    transform: translateX(105%) skewX(var(--slant));
  }
}

.heading {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 0 32px 0 18px;
}

h2 {
  flex: none;
  font: 850 17px/1 var(--font-display);
}

.scope {
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.route {
  flex: 1;
  margin-left: 8px;
}

.flight-route {
  --route-color: #ffffff;
  --route-surface: var(--surface-sidebar);
}

/* 写完之后飞机冲出画面 */
.route-leave-active {
  transition:
    opacity var(--duration-slow),
    transform var(--duration-slow) ease-in;
}

.route-leave-to {
  opacity: 0;
  transform: translateX(60px);
}

.actions {
  display: flex;
  gap: 2px;
  justify-content: flex-end;
  padding-right: 9px;
}

.main {
  /* 与“正在读信”时的骨架同高，写出第一行时纸面不会先缩回去 */
  min-height: 150px;
  padding: 19px 26px 17px 20px;
}

.headline {
  font: 850 21px/1.42 var(--font-display);
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.main ul {
  display: grid;
  gap: 7px;
  margin-top: 12px;
}

.main li {
  position: relative;
  padding-left: 18px;
  font-size: 15px;
  line-height: 1.62;
  overflow-wrap: anywhere;
}

.main li::before {
  position: absolute;
  top: 0.38em;
  left: 3px;
  width: 5px;
  height: 0.88em;
  background: var(--accent);
  content: '';
  transform: skewX(var(--slant));
}

.is-reading {
  animation: reading-breathe 1.5s ease-in-out infinite;
}

@keyframes reading-breathe {
  50% {
    opacity: 0.5;
  }
}

.skeleton li {
  display: flex;
  align-items: center;
  height: 24px;
}

.skeleton li::before {
  opacity: 0.35;
}

.skeleton span {
  height: 10px;
  border-radius: 5px;
  background: var(--surface-pressed);
}

.skeleton li:nth-child(1) span {
  width: 84%;
}

.skeleton li:nth-child(2) span {
  width: 68%;
}

.skeleton li:nth-child(3) span {
  width: 46%;
}

.source {
  margin-top: 15px;
  color: var(--text-tertiary);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

.warning {
  --cursor-color: #ffffff;

  position: relative;
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 13px 22px 13px 44px;
  overflow: hidden;
  background: light-dark(#c2281c, #a12a20);
  color: #ffffff;
  font-size: 15px;
  font-weight: 650;
  line-height: 1.55;
  overflow-wrap: anywhere;
  transform-origin: 50% 0;
}

/* 左侧的警示斜条 */
.warning::before {
  position: absolute;
  inset: 0 auto 0 -12px;
  width: 40px;
  background: repeating-linear-gradient(90deg, #ffc933 0 7px, transparent 7px 14px);
  content: '';
  transform: skewX(var(--slant));
}

.warning-enter-active {
  transition: transform var(--duration-spring) var(--ease-spring);
}

.warning-enter-from {
  transform: scaleY(0);
}

.notice {
  padding: 16px 20px;
}

.print-head {
  --stripe-height: 5px;

  transition: height var(--duration-slow) var(--ease-out);
}

.print-head.is-idle {
  height: 0;
}

@container reader (max-width: 640px) {
  /* 副联挪到下方，抬头右侧只需容下三个按钮 */
  .ticket {
    --stub-width: 134px;
  }

  .paper {
    mask: none;
  }

  .coupons {
    grid-template-columns: minmax(0, 1fr);
  }

  .main {
    padding: 17px 20px 14px;
  }

  .headline {
    font-size: 19px;
  }
}

/* 只剩标题与按钮的位置，往来数量在“正在读”那一行已经说过 */
@container reader (max-width: 400px) {
  .heading {
    padding-right: 0;
  }

  .scope {
    display: none;
  }
}
</style>

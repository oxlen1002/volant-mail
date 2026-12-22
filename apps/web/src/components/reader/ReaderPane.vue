<script setup lang="ts">
import type { MailAddress, MessageSummaryDto } from '@volant/shared/contracts';
import { computed, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { describeFailure } from '../../api/http-client.ts';
import { systemApi } from '../../api/system-api.ts';
import { useBodyTranslation } from '../../composables/use-body-translation.ts';
import { useMessageActions } from '../../composables/use-message-actions.ts';
import { playOnce, readEasing, useMotion } from '../../composables/use-motion.ts';
import { useTheme } from '../../composables/use-theme.ts';
import { useComposerStore } from '../../stores/composer-store.ts';
import { useConfirmStore } from '../../stores/confirm-store.ts';
import { useMailboxStore } from '../../stores/mailbox-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { useReaderStore } from '../../stores/reader-store.ts';
import { useSummaryStore } from '../../stores/summary-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { openExternalLink } from '../../utils/external-link.ts';
import type { LinkInspection } from '../../utils/link-safety.ts';
import { parseAddressList } from '../../utils/mail-address.ts';
import type { RenderedMail } from '../../utils/mail-html.ts';
import SummaryTicket from '../ai/SummaryTicket.vue';
import TranslationBar from '../ai/TranslationBar.vue';
import BaseButton from '../base/BaseButton.vue';
import BaseScrollArea from '../base/BaseScrollArea.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';
import FeedSlot from '../motion/FeedSlot.vue';
import AttachmentStrip from './AttachmentStrip.vue';
import BodyFrame from './BodyFrame.vue';
import EnvelopeHeader from './EnvelopeHeader.vue';
import LetterUnfold from './LetterUnfold.vue';
import QuickReply from './QuickReply.vue';
import ReaderNotices from './ReaderNotices.vue';
import ReaderPlaceholder from './ReaderPlaceholder.vue';
import ReaderToolbar from './ReaderToolbar.vue';
import ThreadList from './ThreadList.vue';

const reader = useReaderStore();
const mailbox = useMailboxStore();
const composer = useComposerStore();
const confirmations = useConfirmStore();
const preferences = usePreferenceStore();
const summaries = useSummaryStore();
const toasts = useToastStore();
const actions = useMessageActions();
const { isDark } = useTheme();
const { isMotionReduced } = useMotion();

const scrollArea = useTemplateRef('scrollArea');
const renderedMail = shallowRef<RenderedMail | null>(null);
const isImageLoadingRequested = ref(false);
const keepsOriginalColors = ref(false);

/** 远程图片：用户逐封同意、信任发件人、或在设置里选择总是加载；垃圾邮件必须逐封同意 */
const areRemoteImagesAllowed = computed(() => {
  if (isImageLoadingRequested.value) {
    return true;
  }
  const isTrusted = preferences.preferences.remoteImages === 'always' || reader.detail?.isSenderTrusted === true;
  return isTrusted && reader.summary?.folderRole !== 'junk';
});
const visibleAttachments = computed(() => reader.detail?.attachments.filter(({ isInline }) => !isInline) ?? []);
/** 回复垃圾邮件等于告诉对方这个地址有人在用，因此不主动提供入口；没有发件人的信则无从回复 */
const isQuickReplyOffered = computed(() => reader.detail !== null && reader.detail.from !== null && reader.detail.folderRole !== 'junk');

// ---------- 翻信 ----------

/** 用 J / K 连续翻看时，每封都完整地折开会碍事：间隔短于这个时间就只轻轻滑入 */
const RAPID_READING_MS = 700;
const letter = useTemplateRef<HTMLElement>('letter');
/** 正在折开的是第几封；为 0 表示没有在播放 */
const unfoldingCount = ref(0);
let openedCount = 0;
let lastOpenedAt = 0;

function presentLetter(): void {
  const now = performance.now();
  const isRapid = now - lastOpenedAt < RAPID_READING_MS;
  lastOpenedAt = now;
  openedCount += 1;
  unfoldingCount.value = isRapid || isMotionReduced.value ? 0 : openedCount;
  void playOnce(
    letter.value,
    { opacity: [0.2, 1], transform: [isRapid ? 'translateY(10px)' : 'translateY(22px) scale(0.985)', 'none'] },
    { duration: isRapid ? 180 : 480, easing: readEasing('--ease-out') },
  );
}

// ---------- 打开与已读 ----------

let markReadTimer = 0;

function scheduleMarkRead(message: MessageSummaryDto): void {
  clearTimeout(markReadTimer);
  const { markReadDelayMs } = preferences.preferences;
  if (message.isRead || markReadDelayMs < 0) {
    return;
  }
  markReadTimer = window.setTimeout(() => void actions.setRead([message.id], true), markReadDelayMs);
}

// 逐封的许可必须赶在新邮件渲染之前收回：缓存过的正文会在同一轮更新里直接画出来，晚一步就会沿用上一封的“显示图片”
watch(
  () => reader.messageId,
  () => {
    isImageLoadingRequested.value = false;
    keepsOriginalColors.value = false;
    renderedMail.value = null;
  },
);
// 翻信要等新邮件的内容就位
watch(
  () => reader.messageId,
  () => {
    scrollArea.value?.viewport?.scrollTo({ top: 0 });
    clearTimeout(markReadTimer);
    if (reader.summary) {
      presentLetter();
      scheduleMarkRead(reader.summary);
    }
  },
  { flush: 'post' },
);
onBeforeUnmount(() => clearTimeout(markReadTimer));

// ---------- 总结 ----------

const summary = computed(() => summaries.find(reader.messageId));

// 读到一半才点总结，结果却出现在上方看不见的地方，需要带用户回到顶部
watch(
  () => [reader.messageId, summary.value !== null] as const,
  ([messageId, isOpen], [previousMessageId]) => {
    if (isOpen && messageId === previousMessageId) {
      scrollArea.value?.viewport?.scrollTo({ top: 0, behavior: isMotionReduced.value ? 'auto' : 'smooth' });
    }
  },
);

function closeMessage(): void {
  mailbox.select(null);
  reader.close();
}

// ---------- 翻译 ----------

const { session: translation, attach: attachTranslation, extend: extendTranslation } = useBodyTranslation();
const translatedSubject = computed(() => {
  const { summary: message } = reader;
  const isShown = message !== null && translation.value !== null && translation.value.view !== 'original';
  return isShown ? (translation.value?.translations.get(message.subject.trim()) ?? null) : null;
});

// ---------- 链接与信任 ----------

async function openLink({ url, host, claimedHost }: LinkInspection): Promise<void> {
  const isConfirmed =
    claimedHost === null ||
    (await confirmations.ask({
      title: '这个链接名不副实',
      description: `文字写的是 ${claimedHost}，实际会打开 ${host}。如果不确定来源，请不要继续。`,
      confirmLabel: `仍然打开 ${host}`,
      isDanger: true,
    }));
  if (isConfirmed) {
    await openExternalLink(url);
  }
}

async function unsubscribe(url: string): Promise<void> {
  if (/^mailto:/i.test(url)) {
    await composer.openNew({ to: parseAddressList(url.slice('mailto:'.length).split('?')[0] ?? ''), accountId: reader.summary?.accountId ?? null });
    return;
  }
  await openExternalLink(url);
}

async function trustSender(): Promise<void> {
  const address = reader.detail?.from?.address;
  if (!address) {
    return;
  }
  try {
    await systemApi.trustSender(address);
    reader.markSenderTrusted(address);
    isImageLoadingRequested.value = true;
    toasts.success(`以后会直接显示 ${address} 的图片`);
  } catch (error) {
    toasts.danger(describeFailure(error).message);
  }
}

function composeTo(address: MailAddress): void {
  void composer.openNew({ to: [address], accountId: reader.summary?.accountId ?? null });
}

function composeToText(addressText: string): void {
  void composer.openNew({ to: parseAddressList(decodeURIComponent(addressText)), accountId: reader.summary?.accountId ?? null });
}

/** 往来邮件可能在别的文件夹里，不一定出现在当前列表中 */
function openRelated(message: MessageSummaryDto): void {
  mailbox.select(message.id);
  void reader.open(message);
}
</script>

<template>
  <section class="reader" aria-label="阅读邮件">
    <ReaderPlaceholder v-if="!reader.summary" />
    <template v-else>
      <ReaderToolbar
        v-model:keeps-original-colors="keepsOriginalColors"
        :message="reader.summary"
        :detail="reader.detail"
        :conversation-count="reader.thread.length"
        @back="closeMessage"
        @unsubscribe="unsubscribe"
      />
      <!-- 取信期间斜纹流动起来，取到就停下 -->
      <AirmailStripe class="edge" :is-flowing="reader.isLoading" />
      <div class="desk">
        <LetterUnfold v-if="unfoldingCount > 0" :key="unfoldingCount" @finished="unfoldingCount = 0" />
        <BaseScrollArea ref="scrollArea" class="scroll">
          <article ref="letter">
            <EnvelopeHeader
              :message="reader.summary"
              :detail="reader.detail"
              :translated-subject="translatedSubject"
              :is-subject-paired="translation?.view === 'bilingual'"
              @compose-to="composeTo"
            />
            <FeedSlot :key="`summary-${reader.summary.id}`" :is-open="summary !== null">
              <SummaryTicket v-if="summary" :message-id="reader.summary.id" :session="summary" :conversation-count="reader.thread.length" />
            </FeedSlot>
            <div v-if="reader.failure" class="failure" role="alert">
              <h2>没能取到正文</h2>
              <p>{{ reader.failure.message }}</p>
              <p v-if="reader.failure.detail" class="failure-detail">{{ reader.failure.detail }}</p>
              <BaseButton icon="arrows-clockwise" @click="reader.retry()">重试</BaseButton>
            </div>
            <div v-else-if="!reader.detail" class="skeleton" role="status" aria-label="正在取信"><span v-for="index in 6" :key="index" /></div>
            <template v-else>
              <AttachmentStrip v-if="visibleAttachments.length > 0" :message-id="reader.detail.id" :attachments="visibleAttachments" />
              <ReaderNotices
                :message="reader.detail"
                :mail="renderedMail"
                :are-remote-images-allowed="areRemoteImagesAllowed"
                @show-images="isImageLoadingRequested = true"
                @trust-sender="trustSender"
                @mark-not-junk="actions.moveToRole([reader.detail.id], 'inbox')"
              />
              <div :key="reader.detail.id" class="body">
                <FeedSlot class="translation" :is-open="translation !== null">
                  <TranslationBar v-if="translation" :message-id="reader.detail.id" :session="translation" />
                </FeedSlot>
                <BodyFrame
                  :message="reader.detail"
                  :are-remote-images-allowed="areRemoteImagesAllowed"
                  :is-dark="isDark"
                  :keeps-original-colors="keepsOriginalColors"
                  :font-size="preferences.preferences.readerFontSize"
                  @rendered="renderedMail = $event"
                  @ready="attachTranslation"
                  @fold-opened="extendTranslation"
                  @open-link="openLink"
                  @compose-to="composeToText"
                />
              </div>
              <ThreadList v-if="reader.thread.length > 1" :messages="reader.thread" :current-id="reader.detail.id" @open="openRelated" />
              <QuickReply v-if="isQuickReplyOffered" :key="`reply-${reader.detail.id}`" :message="reader.detail" />
            </template>
          </article>
        </BaseScrollArea>
      </div>
    </template>
  </section>
</template>

<style scoped>
.reader {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  background: var(--surface-paper);
  container: reader / inline-size;
}

.edge {
  --stripe-height: 6px;
}

.desk {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.scroll {
  flex: 1;
}

article {
  --article-gap: 24px;
  --feed-gap: var(--article-gap);
  --feed-grid-gap: var(--article-gap);

  display: grid;
  gap: var(--article-gap);
  max-width: 920px;
  margin: 0 auto;
  padding: 34px 48px 48px;
  transform-origin: 50% 0;
}

@container reader (max-width: 640px) {
  article {
    padding-inline: 22px;
  }
}

.body {
  min-width: 0;
}

/* 往下读时停在顶部，长信读到一半也能随时对照原文 */
.translation {
  --feed-gap: 18px;
  --feed-grid-gap: 0px;

  position: sticky;
  top: 10px;
  z-index: 2;
  /* 工具条下方的留白盖在正文上，不应挡住点击 */
  pointer-events: none;
}

.translation-bar {
  pointer-events: auto;
}

.failure {
  display: grid;
  gap: 6px;
  justify-items: start;
  padding: 20px;
  border-radius: var(--radius-medium);
  background: var(--surface-sunken);
  color: var(--text-secondary);
}

.failure h2 {
  color: var(--text-primary);
  font-size: 15px;
}

.failure-detail {
  font: 12.5px/1.6 var(--font-code);
  overflow-wrap: anywhere;
}

.failure .button {
  margin-top: 8px;
}

.skeleton {
  display: grid;
  gap: 15px;
  padding-top: 10px;
  animation: body-breathe 1.6s ease-in-out infinite;
}

.skeleton span {
  height: 11px;
  border-radius: 6px;
  background: var(--surface-pressed);
}

.skeleton span:nth-child(3n) {
  width: 62%;
}

.skeleton span:nth-child(3n + 1) {
  width: 94%;
}

.skeleton span:nth-child(3n + 2) {
  width: 86%;
}

@keyframes body-breathe {
  50% {
    opacity: 0.45;
  }
}
</style>

<script setup lang="ts">
import type { DraftMode } from '@volant/shared/contracts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { getDraftAttachmentUrl } from '../../api/draft-api.ts';
import { adoptPastedImages } from '../../composables/use-image-adoption.ts';
import { useLandmark } from '../../composables/use-landmark.ts';
import { useLayout } from '../../composables/use-layout.ts';
import { useMotion } from '../../composables/use-motion.ts';
import { useRichText } from '../../composables/use-rich-text.ts';
import { useTheme } from '../../composables/use-theme.ts';
import { MODIFIER_LABEL } from '../../constants/shortcuts.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useComposerStore, type SaveState } from '../../stores/composer-store.ts';
import { QUOTE_SELECTOR, toEditorHtml, toStoredHtml } from '../../utils/editor-html.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';
import ComposerAttachments from './ComposerAttachments.vue';
import FormatToolbar from './FormatToolbar.vue';
import RecipientField from './RecipientField.vue';
import SenderStampPicker from './SenderStampPicker.vue';

const FORMAT_BAR_STORAGE_KEY = 'volant-format-bar';
/** 盖戳动画的时长；看清邮戳落下之后信才离开 */
const STAMP_DURATION_MS = 440;

const SAVE_LABELS: Record<SaveState, string> = { pending: '', saving: '正在保存…', saved: '已保存到本机', failed: '没有保存成功' };
const MODE_TITLES: Record<DraftMode, string> = { new: '写信', reply: '回复', 'reply-all': '回复全部', forward: '转发', edit: '继续写' };

const composer = useComposerStore();
const accounts = useAccountStore();
const editor = useRichText();
const { isSingleColumn } = useLayout();
const { isDark } = useTheme();
const { isMotionReduced } = useMotion();

const composerWindow = useTemplateRef<HTMLElement>('composerWindow');
const surface = useTemplateRef<HTMLElement>('surface');
const recipientField = useTemplateRef('recipientField');
const ccField = useTemplateRef('ccField');
const fileInput = useTemplateRef<HTMLInputElement>('fileInput');
const imageInput = useTemplateRef<HTMLInputElement>('imageInput');

const isCopyVisible = ref(composer.fields.cc.length > 0 || composer.fields.bcc.length > 0);
const isFormatBarVisible = ref(localStorage.getItem(FORMAT_BAR_STORAGE_KEY) === 'true');
const isQuoteCollapsed = ref(false);
const isStamped = ref(false);
const isDropTarget = ref(false);

const isMinimized = computed(() => composer.windowMode === 'minimized');
const isExpanded = computed(() => composer.windowMode === 'expanded');
const modeTitle = computed(() => MODE_TITLES[composer.mode]);
const title = computed(() => composer.fields.subject.trim() || modeTitle.value);
const saveLabel = computed(() => SAVE_LABELS[composer.saveState]);

const accountId = computed({
  get: () => composer.fields.accountId,
  set: (nextAccountId) => {
    composer.updateFields({ accountId: nextAccountId });
    editor.replaceSignature(accounts.accountById.get(nextAccountId)?.signatureHtml ?? '');
  },
});

// 寄出后，信封从写信窗所在的位置起飞
useLandmark(() => 'composer', composerWindow);

watch(isFormatBarVisible, (isVisible) => localStorage.setItem(FORMAT_BAR_STORAGE_KEY, String(isVisible)));

// ---------- 编辑器 ----------

function resolveInlineImage(contentId: string): string | null {
  const attachment = composer.attachments.find((candidate) => candidate.contentId === contentId);
  return attachment && composer.draftId ? getDraftAttachmentUrl(composer.draftId, attachment.id) : null;
}

async function insertImages(files: readonly File[]): Promise<void> {
  for (const file of files) {
    const attachment = await composer.uploadFile(file, true);
    if (attachment && composer.draftId) {
      editor.insertInlineImage(getDraftAttachmentUrl(composer.draftId, attachment.id), attachment.contentId);
    }
  }
}

async function adoptImages(): Promise<void> {
  const root = editor.getRoot();
  if (root && composer.draftId) {
    const hasAdopted = await adoptPastedImages(root, composer.draftId, (file) => composer.uploadFile(file, true));
    if (hasAdopted) {
      editor.notifyChanged();
    }
  }
}

function expandQuote(): void {
  isQuoteCollapsed.value = false;
  editor.focus();
}

onMounted(async () => {
  if (!surface.value) {
    return;
  }
  editor.mount(surface.value, {
    html: toEditorHtml(composer.initialBodyHtml, resolveInlineImage),
    onChange: composer.markBodyChanged,
    onPasteImages: (files) => void insertImages(files),
    onPasted: () => void adoptImages(),
  });
  composer.registerEditor({ readHtml: () => toStoredHtml(editor.readHtml()) });
  // 回复时先收起历史邮件；转发的重点就是原文，保持展开
  const isReply = composer.mode === 'reply' || composer.mode === 'reply-all';
  isQuoteCollapsed.value = isReply && surface.value.querySelector(QUOTE_SELECTOR) !== null;
  await nextTick();
  if (composer.fields.to.length > 0) {
    editor.focus();
  } else {
    recipientField.value?.focus();
  }
});
onBeforeUnmount(() => {
  composer.registerEditor(null);
  editor.destroy();
});

// ---------- 附件 ----------

function pickFiles(event: Event, handle: (files: File[]) => void): void {
  const picker = event.target as HTMLInputElement;
  handle([...(picker.files ?? [])]);
  picker.value = '';
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

function handleDragOver(event: DragEvent): void {
  if (hasFiles(event)) {
    event.preventDefault();
    isDropTarget.value = true;
  }
}

function handleDrop(event: DragEvent): void {
  isDropTarget.value = false;
  if (hasFiles(event)) {
    event.preventDefault();
    void composer.attachFiles([...(event.dataTransfer?.files ?? [])]);
  }
}

// ---------- 窗口 ----------

async function showCopyFields(): Promise<void> {
  isCopyVisible.value = true;
  await nextTick();
  ccField.value?.focus();
}

function toggleMinimized(): void {
  composer.windowMode = isMinimized.value ? 'docked' : 'minimized';
}

function toggleExpanded(): void {
  composer.windowMode = isExpanded.value ? 'docked' : 'expanded';
}

async function send(): Promise<void> {
  const isSent = await composer.send(async () => {
    isStamped.value = true;
    await new Promise((resolve) => setTimeout(resolve, isMotionReduced.value ? 0 : STAMP_DURATION_MS));
  });
  if (!isSent) {
    isStamped.value = false;
  }
}

function handleKeydown(event: KeyboardEvent): void {
  const isModified = event.ctrlKey || event.metaKey;
  if (isModified && event.key === 'Enter') {
    event.preventDefault();
    recipientField.value?.commit();
    void send();
  } else if (isModified && event.key.toLowerCase() === 's') {
    event.preventDefault();
    void composer.saveQuietly();
  } else if (event.key === 'Escape' && !event.isComposing) {
    event.stopPropagation();
    void composer.close();
  }
}

/** 后台连不上时关窗会丢掉还没存下的内容，由浏览器先问一句 */
function confirmLeaving(event: BeforeUnloadEvent): void {
  if (composer.saveState === 'failed') {
    event.preventDefault();
  }
}

/** 关窗前把最后几个字也存下来 */
function saveBeforeLeaving(): void {
  void composer.saveQuietly();
}

onMounted(() => {
  window.addEventListener('beforeunload', confirmLeaving);
  window.addEventListener('pagehide', saveBeforeLeaving);
});
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', confirmLeaving);
  window.removeEventListener('pagehide', saveBeforeLeaving);
});
</script>

<template>
  <section
    ref="composerWindow"
    class="composer"
    :class="{ 'is-expanded': isExpanded, 'is-minimized': isMinimized }"
    role="dialog"
    :aria-label="title"
    @keydown="handleKeydown"
    @dragover="handleDragOver"
    @dragleave.self="isDropTarget = false"
    @drop="handleDrop"
  >
    <AirmailStripe class="edge" :is-flowing="composer.isSending || composer.pendingUploads.length > 0" />
    <header class="title-bar" @dblclick="toggleExpanded">
      <p class="title truncate"><strong>{{ modeTitle }}</strong><span v-if="isMinimized && title !== modeTitle">{{ title }}</span></p>
      <span class="save-state" :class="{ 'is-failed': composer.saveState === 'failed' }" role="status">{{ saveLabel }}</span>
      <BaseIconButton :icon="isMinimized ? 'corners-out' : 'minus'" :label="isMinimized ? '还原' : '最小化'" :size="28" :icon-size="15" @click="toggleMinimized" />
      <BaseIconButton v-if="!isMinimized && !isSingleColumn" :icon="isExpanded ? 'corners-in' : 'corners-out'" :label="isExpanded ? '还原' : '放大'" :size="28" :icon-size="15" @click="toggleExpanded" />
      <BaseIconButton icon="x" label="保存并关闭" shortcut="Esc" :size="28" :icon-size="15" @click="composer.close()" />
    </header>

    <div v-show="!isMinimized" class="sheet">
      <div class="address-block">
        <div class="address-fields">
          <RecipientField
            ref="recipientField"
            label="收件人"
            :model-value="composer.fields.to"
            @update:model-value="composer.updateFields({ to: $event })"
          >
            <button v-if="!isCopyVisible" class="copy-toggle" type="button" @click="showCopyFields">抄送/密送</button>
          </RecipientField>
          <template v-if="isCopyVisible">
            <RecipientField ref="ccField" label="抄送" :model-value="composer.fields.cc" @update:model-value="composer.updateFields({ cc: $event })" />
            <RecipientField label="密送" :model-value="composer.fields.bcc" @update:model-value="composer.updateFields({ bcc: $event })" />
          </template>
          <label class="subject">
            <span>主题</span>
            <input
              :value="composer.fields.subject"
              type="text"
              maxlength="998"
              @input="composer.updateFields({ subject: ($event.target as HTMLInputElement).value })"
              @keydown.enter.prevent="editor.focus()"
              @keydown.tab.exact.prevent="editor.focus()"
            />
          </label>
        </div>
        <SenderStampPicker v-model="accountId" class="stamp" :accounts="accounts.accounts" :is-stamped="isStamped" />
      </div>

      <div class="body" @click.self="editor.focus()">
        <div ref="surface" class="surface rich-text" :class="{ 'is-quote-collapsed': isQuoteCollapsed, 'is-dark': isDark }" aria-label="正文" />
        <button v-if="isQuoteCollapsed" v-tooltip="'显示引用的原文'" class="quote-toggle" type="button" aria-label="显示引用的原文" @click="expandQuote">•••</button>
      </div>

      <ComposerAttachments
        v-if="composer.draftId && (composer.visibleAttachments.length > 0 || composer.pendingUploads.length > 0)"
        :draft-id="composer.draftId"
        :attachments="composer.visibleAttachments"
        :pending-uploads="composer.pendingUploads"
        @remove="composer.removeAttachment"
      />

      <FormatToolbar v-if="isFormatBarVisible" class="format-bar" :controller="editor" />
      <footer class="action-bar">
        <BaseButton v-tooltip="{ text: '寄出', shortcut: `${MODIFIER_LABEL} Enter` }" class="send" variant="primary" icon="paper-plane-tilt" :is-loading="composer.isSending" @click="send">寄出</BaseButton>
        <!-- 保持光标留在正文里，点完按钮可以接着打字 -->
        <span class="tools" @mousedown.prevent>
          <BaseIconButton icon="text-aa" label="文字格式" :is-active="isFormatBarVisible" @click="isFormatBarVisible = !isFormatBarVisible" />
          <BaseIconButton icon="paperclip" label="添加附件" @click="fileInput?.click()" />
          <BaseIconButton icon="image" label="插入图片" @click="imageInput?.click()" />
        </span>
        <BaseIconButton icon="trash" label="删除草稿" @click="composer.discard()" />
      </footer>
    </div>

    <div v-if="isDropTarget" class="drop-hint" @dragleave="isDropTarget = false"><BaseIcon name="paperclip" :size="26" />松开以添加附件</div>
    <input ref="fileInput" type="file" multiple hidden @change="pickFiles($event, (files) => void composer.attachFiles(files))" />
    <input ref="imageInput" type="file" accept="image/*" multiple hidden @change="pickFiles($event, (files) => void insertImages(files))" />
  </section>
</template>

<style scoped>
.composer {
  position: fixed;
  right: 24px;
  bottom: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  width: min(640px, calc(100vw - 32px));
  height: min(668px, calc(100vh - 40px));
  overflow: hidden;
  border-radius: var(--radius-large) var(--radius-large) 0 0;
  background: var(--surface-raised);
  box-shadow:
    0 0 0 1px var(--line),
    var(--shadow-overlay);
  transition:
    width var(--duration-slow) var(--ease-glide),
    height var(--duration-slow) var(--ease-glide),
    right var(--duration-slow) var(--ease-glide),
    bottom var(--duration-slow) var(--ease-glide);
}

/* 进出场由外壳触发。样式必须与 .composer 放在一起：按需加载的样式表晚于外壳，写在外壳里会被上面的 transition 覆盖 */
.composer-enter-active {
  transform-origin: 100% 100%;
  transition:
    opacity var(--duration-quick),
    transform var(--duration-spring) var(--ease-glide);
}

.composer-enter-from {
  opacity: 0;
  transform: translateY(72%) rotate(2.5deg);
}

.composer-leave-active {
  transition:
    opacity 240ms ease-in,
    transform 240ms cubic-bezier(0.5, 0, 0.9, 0.5);
}

.composer-leave-to {
  opacity: 0;
  transform: translateY(46%) scale(0.95);
}

.composer-seal-leave-active {
  transition:
    opacity 200ms ease-in,
    transform 200ms ease-in;
}

.composer-seal-leave-to {
  opacity: 0;
  transform: scale(0.5, 0.3);
}

.edge {
  --stripe-height: 8px;
}

.is-expanded {
  right: calc(50vw - min(460px, 50vw - 24px));
  bottom: 4vh;
  width: min(920px, calc(100vw - 48px));
  height: 92vh;
  border-radius: var(--radius-large);
}

.is-minimized {
  width: 320px;
  height: 56px;
}

.title-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 48px;
  padding: 0 10px 0 22px;
}

.title {
  flex: 1;
}

.title strong {
  font: 900 19px/1 var(--font-display);
  letter-spacing: 0.06em;
}

.title span {
  margin-left: 10px;
  color: var(--text-secondary);
}

.save-state {
  margin-right: 6px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.save-state.is-failed {
  color: var(--danger);
}

.is-minimized .save-state {
  display: none;
}

.sheet {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.address-block {
  display: flex;
  flex: none;
  gap: 20px;
  padding: 0 22px;
}

.address-fields {
  flex: 1;
  min-width: 0;
}

.stamp {
  margin-top: 4px;
}

.copy-toggle {
  flex: none;
  padding: 0 6px;
  border-radius: var(--radius-small);
  color: var(--text-tertiary);
  font-size: 13px;
  line-height: 28px;
}

.copy-toggle:hover {
  color: var(--accent);
}

.subject {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 50px;
  border-bottom: 1px solid var(--line-soft);
}

.subject span {
  flex: none;
  min-width: 44px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.subject input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  background: none;
  font: 800 19px/1.3 var(--font-display);
}

.subject input:focus-visible {
  box-shadow: none;
}

.body {
  flex: 1;
  min-height: 0;
  padding: 18px 22px 22px;
  overflow: auto;
  cursor: text;
}

.surface {
  min-height: 120px;
  /* 引用的邮件可能比窗口宽 */
  overflow-x: auto;
  font-size: 15px;
  line-height: 1.75;
}

.surface.is-quote-collapsed :deep(.volant-quote) {
  display: none;
}

.quote-toggle {
  height: 20px;
  margin-top: 6px;
  padding: 0 9px;
  border-radius: 10px;
  background: var(--surface-pressed);
  color: var(--text-secondary);
  font-size: 9px;
  letter-spacing: 1px;
  line-height: 20px;
}

.quote-toggle:hover {
  color: var(--text-primary);
}

.format-bar {
  flex: none;
  padding: 5px 16px;
  border-top: 1px solid var(--line-soft);
}

.action-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  height: 62px;
  padding: 0 16px 0 22px;
  border-top: 1px solid var(--line-soft);
}

.send {
  height: 40px;
  padding: 0 22px;
  font-weight: 800;
  letter-spacing: 0.06em;
}

.tools {
  display: flex;
  flex: 1;
  gap: 2px;
}

.drop-hint {
  position: absolute;
  inset: 8px 0 0;
  z-index: 8;
  display: grid;
  gap: 8px;
  place-content: center;
  justify-items: center;
  background: color-mix(in srgb, var(--accent-wash) 92%, transparent);
  color: var(--accent-strong);
  font: 850 18px/1.4 var(--font-display);
  animation: drop-hint-appear var(--duration-normal) var(--ease-out);
}

.drop-hint .icon {
  animation: drop-hint-bob 700ms ease-in-out infinite alternate;
}

@keyframes drop-hint-appear {
  from {
    opacity: 0;
    transform: scale(1.03);
  }
}

@keyframes drop-hint-bob {
  to {
    transform: translateY(-8px) rotate(-10deg);
  }
}

@media (max-width: 759px) {
  .composer:not(.is-minimized) {
    right: 0;
    width: 100vw;
    height: 100vh;
    border-radius: 0;
  }
}
</style>

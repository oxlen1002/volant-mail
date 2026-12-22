<script setup lang="ts">
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { useLandmark } from '../../composables/use-landmark.ts';
import { MODIFIER_LABEL } from '../../constants/shortcuts.ts';
import { useComposerStore } from '../../stores/composer-store.ts';
import { getShortName } from '../../utils/mail-address.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';

const { message } = defineProps<{ message: MessageSummaryDto }>();

const composer = useComposerStore();
const quickReply = useTemplateRef<HTMLElement>('quickReply');
const textArea = useTemplateRef<HTMLTextAreaElement>('textArea');
const text = ref('');
const isWriting = ref(false);
const isSending = ref(false);

// 寄出后，信封从回信框所在的位置起飞
useLandmark(() => 'quick-reply', quickReply);

const recipientName = computed(() => (message.from ? getShortName(message.from) : '对方'));

async function startWriting(): Promise<void> {
  isWriting.value = true;
  await nextTick();
  textArea.value?.focus();
}

function cancel(): void {
  isWriting.value = false;
}

async function send(): Promise<void> {
  if (!text.value.trim() || isSending.value) {
    return;
  }
  isSending.value = true;
  const isSent = await composer.sendQuickReply(message, text.value);
  isSending.value = false;
  if (isSent) {
    text.value = '';
    isWriting.value = false;
  }
}

/** 需要附件或格式时，带着已写的内容转到完整的写信窗 */
async function continueInComposer(): Promise<void> {
  await composer.openFromMessage(message, 'reply', { initialText: text.value });
  text.value = '';
  isWriting.value = false;
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    void send();
  } else if (event.key === 'Escape' && !event.isComposing) {
    event.stopPropagation();
    cancel();
  }
}
</script>

<template>
  <div ref="quickReply" class="quick-reply">
    <div v-if="!isWriting" class="prompts">
      <button class="prompt" type="button" @click="startWriting"><BaseIcon name="arrow-bend-up-left" :size="17" />{{ text ? '继续写回信…' : `给 ${recipientName} 回信…` }}</button>
      <BaseButton icon="arrow-bend-double-up-left" @click="composer.openFromMessage(message, 'reply-all')">回复全部</BaseButton>
      <BaseButton icon="arrow-bend-up-right" @click="composer.openFromMessage(message, 'forward')">转发</BaseButton>
    </div>
    <div v-else class="writer">
      <textarea ref="textArea" v-model="text" rows="4" :aria-label="`给 ${recipientName} 回信`" :placeholder="`给 ${recipientName} 回信`" @keydown="handleKeydown" />
      <footer>
        <BaseButton v-tooltip="{ text: '寄出', shortcut: `${MODIFIER_LABEL} Enter` }" variant="primary" size="small" icon="paper-plane-tilt" :is-loading="isSending" :disabled="!text.trim()" @click="send">寄出</BaseButton>
        <BaseButton variant="quiet" size="small" icon="corners-out" @click="continueInComposer">在写信窗中继续</BaseButton>
        <BaseButton variant="quiet" size="small" @click="cancel">收起</BaseButton>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.prompts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.prompt {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 9px;
  min-width: 220px;
  height: 34px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-medium);
  color: var(--text-tertiary);
  cursor: text;
  transition: border-color var(--duration-quick);
}

.prompt .icon {
  transition: transform var(--duration-spring) var(--ease-spring);
}

.prompt:hover {
  border-color: var(--accent);
}

.prompt:hover .icon {
  transform: translateX(-3px) rotate(-12deg);
}

.writer {
  border: 1px solid var(--line);
  border-radius: 11px;
  transition: border-color var(--duration-quick);
  animation: writer-open var(--duration-slow) var(--ease-glide);
}

@keyframes writer-open {
  from {
    opacity: 0;
    transform: translateY(14px) scaleY(0.72);
  }
}

.writer:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 15%, transparent);
}

textarea {
  display: block;
  width: 100%;
  min-height: 96px;
  max-height: 360px;
  padding: 13px 15px 6px;
  border: 0;
  background: none;
  field-sizing: content;
  font-size: 15px;
  line-height: 1.7;
  resize: none;
}

textarea:focus-visible {
  box-shadow: none;
}

textarea::placeholder {
  color: var(--text-tertiary);
}

footer {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 9px 9px;
}
</style>

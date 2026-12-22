<script setup lang="ts">
import { LIMITS } from '@volant/shared/limits';
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { useRichText } from '../../composables/use-rich-text.ts';
import { useTheme } from '../../composables/use-theme.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { extractPlainText, toEditorHtml, toStoredHtml } from '../../utils/editor-html.ts';
import BaseButton from '../base/BaseButton.vue';
import FormatToolbar from '../composer/FormatToolbar.vue';

const { signatureHtml, isSaving } = defineProps<{ signatureHtml: string; isSaving: boolean }>();
const emit = defineEmits<{ save: [signatureHtml: string] }>();

const toasts = useToastStore();
const editor = useRichText();
const { isDark } = useTheme();
const surface = useTemplateRef<HTMLElement>('surface');
const isChanged = ref(false);

/** 签名会附在每封信里，内嵌图片会让每封信都带上附件，因此只允许网址图片 */
function removeEmbeddedImages(): void {
  const embeddedImages = editor.getRoot()?.querySelectorAll('img:not([src^="http"])') ?? [];
  for (const image of embeddedImages) {
    image.remove();
  }
  if (embeddedImages.length > 0) {
    warnAboutImages();
  }
}

function warnAboutImages(): void {
  toasts.info('签名里不能放本地图片，请改用文字或网址图片');
}

function save(): void {
  const editedHtml = toStoredHtml(editor.readHtml());
  const isBlank = extractPlainText(editedHtml) === '' && !editedHtml.includes('<img');
  if (editedHtml.length > LIMITS.signatureLength) {
    toasts.danger('签名太长了，请删减格式或内容');
    return;
  }
  emit('save', isBlank ? '' : editedHtml);
  isChanged.value = false;
}

onMounted(() => {
  if (surface.value) {
    editor.mount(surface.value, {
      html: toEditorHtml(signatureHtml, () => null),
      onChange: () => (isChanged.value = true),
      onPasteImages: warnAboutImages,
      onPasted: removeEmbeddedImages,
    });
  }
});
onBeforeUnmount(() => editor.destroy());
</script>

<template>
  <div class="signature">
    <div class="frame">
      <FormatToolbar class="format-bar" :controller="editor" />
      <div ref="surface" class="surface rich-text" :class="{ 'is-dark': isDark }" aria-label="签名内容" />
    </div>
    <BaseButton size="small" :disabled="!isChanged" :is-loading="isSaving" @click="save">保存签名</BaseButton>
  </div>
</template>

<style scoped>
.signature {
  display: grid;
  gap: 9px;
  justify-items: start;
}

.frame {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: var(--radius-medium);
  background: var(--surface-paper);
}

.frame:focus-within {
  border-color: var(--accent);
}

.format-bar {
  padding: 4px 8px;
  border-bottom: 1px solid var(--line-soft);
}

.surface {
  min-height: 92px;
  max-height: 240px;
  padding: 11px 14px;
  overflow: auto;
  line-height: 1.7;
}
</style>

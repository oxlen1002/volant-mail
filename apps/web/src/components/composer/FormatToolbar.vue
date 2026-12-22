<script setup lang="ts">
import { ref } from 'vue';
import type { RichTextController, TextAlignment } from '../../composables/use-rich-text.ts';
import { useTheme } from '../../composables/use-theme.ts';
import type { IconName } from '../../constants/icons.ts';
import { MODIFIER_LABEL } from '../../constants/shortcuts.ts';
import { TEXT_COLORS } from '../../constants/text-colors.ts';
import { getDisplayColor } from '../../utils/rich-text-colors.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseDialog from '../base/BaseDialog.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import BaseTextField from '../base/BaseTextField.vue';

const { controller } = defineProps<{ controller: RichTextController }>();

const FONT_SIZES: ReadonlyArray<{ label: string; size: string | null; previewSize: string }> = [
  { label: '小', size: '12px', previewSize: '12px' },
  { label: '正常', size: null, previewSize: '14px' },
  { label: '大', size: '18px', previewSize: '17px' },
  { label: '特大', size: '26px', previewSize: '21px' },
];
const ALIGNMENTS: ReadonlyArray<{ label: string; icon: IconName; alignment: TextAlignment }> = [
  { label: '左对齐', icon: 'text-align-left', alignment: 'left' },
  { label: '居中', icon: 'text-align-center', alignment: 'center' },
  { label: '右对齐', icon: 'text-align-right', alignment: 'right' },
];

const { isDark } = useTheme();
const isLinkDialogOpen = ref(false);
const linkUrl = ref('');

function handleLinkClick(): void {
  if (controller.format.isLink) {
    controller.removeLink();
    return;
  }
  linkUrl.value = '';
  isLinkDialogOpen.value = true;
}

function confirmLink(): void {
  isLinkDialogOpen.value = false;
  if (linkUrl.value.trim()) {
    controller.insertLink(linkUrl.value);
  }
}
</script>

<template>
  <div>
    <!-- 按下时不能夺走编辑器的焦点，否则选区会丢失 -->
    <div class="toolbar" role="toolbar" aria-label="文字格式" @mousedown.prevent>
      <BaseMenu label="字号" placement="top-start">
        <template #trigger="{ toggle, isOpen }">
          <BaseIconButton icon="text-aa" label="字号" :size="30" :is-active="isOpen" @click="toggle" />
        </template>
        <BaseMenuItem v-for="option in FONT_SIZES" :key="option.label" @click="controller.setFontSize(option.size)">
          <span :style="{ fontSize: option.previewSize }">{{ option.label }}</span>
        </BaseMenuItem>
      </BaseMenu>
      <BaseMenu label="文字颜色" placement="top-start">
        <template #trigger="{ toggle, isOpen }">
          <BaseIconButton icon="palette" label="文字颜色" :size="30" :is-active="isOpen" @click="toggle" />
        </template>
        <div class="swatches">
          <button
            v-for="option in TEXT_COLORS"
            :key="option.label"
            type="button"
            role="menuitem"
            :title="option.label"
            :aria-label="option.label"
            :style="{ '--swatch': getDisplayColor(option.color, isDark) }"
            @click="controller.setTextColor(option.color)"
          />
        </div>
      </BaseMenu>
      <span class="divider" />
      <BaseIconButton icon="text-bold" label="加粗" :shortcut="`${MODIFIER_LABEL} B`" :size="30" :is-active="controller.format.isBold" @click="controller.toggleBold()" />
      <BaseIconButton icon="text-italic" label="斜体" :shortcut="`${MODIFIER_LABEL} I`" :size="30" :is-active="controller.format.isItalic" @click="controller.toggleItalic()" />
      <BaseIconButton icon="text-underline" label="下划线" :shortcut="`${MODIFIER_LABEL} U`" :size="30" :is-active="controller.format.isUnderlined" @click="controller.toggleUnderline()" />
      <BaseIconButton icon="text-strikethrough" label="删除线" :size="30" :is-active="controller.format.isStruck" @click="controller.toggleStrikethrough()" />
      <span class="divider" />
      <BaseIconButton icon="list-bullets" label="项目符号" :size="30" :is-active="controller.format.listType === 'bullet'" @click="controller.toggleList('bullet')" />
      <BaseIconButton icon="list-numbers" label="编号列表" :size="30" :is-active="controller.format.listType === 'number'" @click="controller.toggleList('number')" />
      <BaseIconButton icon="quotes" label="引用" :size="30" :is-active="controller.format.isQuoted" @click="controller.toggleQuote()" />
      <BaseMenu label="对齐" placement="top-start">
        <template #trigger="{ toggle, isOpen }">
          <BaseIconButton icon="text-align-left" label="对齐" :size="30" :is-active="isOpen" @click="toggle" />
        </template>
        <BaseMenuItem v-for="option in ALIGNMENTS" :key="option.alignment" :icon="option.icon" @click="controller.setAlignment(option.alignment)">
          {{ option.label }}
        </BaseMenuItem>
      </BaseMenu>
      <span class="divider" />
      <BaseIconButton icon="link" :label="controller.format.isLink ? '移除链接' : '插入链接'" :size="30" :is-active="controller.format.isLink" @click="handleLinkClick" />
      <BaseIconButton icon="eraser" label="清除格式" :size="30" @click="controller.clearFormatting()" />
    </div>
    <BaseDialog v-if="isLinkDialogOpen" title="插入链接" @close="isLinkDialogOpen = false">
      <form class="link-form" @submit.prevent="confirmLink">
        <BaseTextField v-model="linkUrl" label="网址或邮箱地址" placeholder="https://" autofocus />
        <div class="link-actions">
          <BaseButton @click="isLinkDialogOpen = false">取消</BaseButton>
          <BaseButton variant="primary" type="submit" :disabled="!linkUrl.trim()">插入</BaseButton>
        </div>
      </form>
    </BaseDialog>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 1px;
}

.divider {
  width: 1px;
  height: 16px;
  margin: 0 5px;
  background: var(--line);
}

.swatches {
  display: grid;
  grid-template-columns: repeat(4, 34px);
  gap: 7px;
  justify-content: space-between;
  padding: 7px;
}

.swatches button {
  height: 32px;
  border-radius: var(--radius-small);
  background: var(--swatch);
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 12%);
}

.swatches button:hover,
.swatches button:focus-visible {
  box-shadow:
    0 0 0 2px var(--surface-raised),
    0 0 0 4px var(--swatch);
}

.link-form {
  display: grid;
  gap: 18px;
}

.link-actions {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
}
</style>

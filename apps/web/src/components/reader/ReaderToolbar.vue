<script setup lang="ts">
import type { DraftMode, MessageDetailDto, MessageSummaryDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { getMessageSourceUrl } from '../../api/message-api.ts';
import { useLayout } from '../../composables/use-layout.ts';
import { useMessageActions } from '../../composables/use-message-actions.ts';
import { useTheme } from '../../composables/use-theme.ts';
import { useComposerStore } from '../../stores/composer-store.ts';
import { downloadFile } from '../../utils/download.ts';
import ReaderAiActions from '../ai/ReaderAiActions.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import MoveTargetMenu from '../message-list/MoveTargetMenu.vue';

const keepsOriginalColors = defineModel<boolean>('keepsOriginalColors', { required: true });
const { message, detail } = defineProps<{ message: MessageSummaryDto; detail: MessageDetailDto | null; conversationCount: number }>();
const emit = defineEmits<{ back: []; unsubscribe: [url: string] }>();

const composer = useComposerStore();
const actions = useMessageActions();
const { isSingleColumn } = useLayout();
const { isDark } = useTheme();

const isInJunk = computed(() => message.folderRole === 'junk');
const isInTrash = computed(() => message.folderRole === 'trash');

function compose(mode: Exclude<DraftMode, 'new' | 'edit'>): void {
  void composer.openFromMessage(message, mode);
}
</script>

<template>
  <div class="toolbar" role="toolbar" aria-label="邮件操作">
    <BaseIconButton v-if="isSingleColumn" icon="arrow-left" label="返回列表" @click="emit('back')" />
    <BaseIconButton v-if="message.folderRole !== 'archive'" icon="archive" label="归档" shortcut="E" @click="actions.moveToRole([message.id], 'archive')" />
    <BaseIconButton icon="trash" :label="isInTrash ? '彻底删除' : '删除'" shortcut="Delete" @click="actions.remove([message])" />
    <MoveTargetMenu :messages="[message]" />
    <BaseIconButton class="in-bar" icon="envelope-simple" label="标为未读" shortcut="U" @click="actions.setRead([message.id], false)" />
    <BaseIconButton
      :class="{ 'is-starred': message.isStarred }"
      :icon="message.isStarred ? 'star-fill' : 'star'"
      :label="message.isStarred ? '取消星标' : '加星标'"
      shortcut="S"
      @click="actions.setStarred([message.id], !message.isStarred)"
    />
    <ReaderAiActions :message="message" :detail="detail" :conversation-count="conversationCount" />
    <span class="spacer" />
    <BaseIconButton icon="arrow-bend-up-left" label="回复" shortcut="R" :disabled="composer.isOpening" @click="compose('reply')" />
    <BaseIconButton class="in-bar" icon="arrow-bend-double-up-left" label="回复全部" shortcut="A" :disabled="composer.isOpening" @click="compose('reply-all')" />
    <BaseIconButton class="in-bar" icon="arrow-bend-up-right" label="转发" shortcut="F" :disabled="composer.isOpening" @click="compose('forward')" />
    <BaseMenu label="更多操作" placement="bottom-end">
      <template #trigger="{ toggle, isOpen }">
        <BaseIconButton icon="dots-three" label="更多" :is-active="isOpen" @click="toggle" />
      </template>
      <BaseMenuItem class="in-menu" icon="arrow-bend-double-up-left" :disabled="composer.isOpening" @click="compose('reply-all')">回复全部</BaseMenuItem>
      <BaseMenuItem class="in-menu" icon="arrow-bend-up-right" :disabled="composer.isOpening" @click="compose('forward')">转发</BaseMenuItem>
      <BaseMenuItem class="in-menu" icon="envelope-simple" @click="actions.setRead([message.id], false)">标为未读</BaseMenuItem>
      <BaseMenuItem v-if="isInJunk || isInTrash" icon="tray" @click="actions.moveToRole([message.id], 'inbox')">
        {{ isInJunk ? '不是垃圾邮件' : '放回收件箱' }}
      </BaseMenuItem>
      <BaseMenuItem v-if="!isInJunk" icon="warning-octagon" @click="actions.moveToRole([message.id], 'junk')">标为垃圾邮件</BaseMenuItem>
      <BaseMenuItem v-if="detail?.unsubscribeUrl" icon="eye-slash" @click="emit('unsubscribe', detail.unsubscribeUrl)">退订此类邮件</BaseMenuItem>
      <BaseMenuItem v-if="isDark" icon="sun" :is-checked="keepsOriginalColors" @click="keepsOriginalColors = !keepsOriginalColors">以原始配色显示</BaseMenuItem>
      <BaseMenuItem icon="download-simple" @click="downloadFile(getMessageSourceUrl(message.id))">保存原始邮件 (.eml)</BaseMenuItem>
    </BaseMenu>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
  height: 58px;
  padding: 0 20px;
}

.spacer {
  flex: 1;
}

.is-starred {
  color: var(--star);
}

.in-menu {
  display: none;
}

/* 一行放不下时，不常用的几个操作收进“更多” */
@container reader (max-width: 480px) {
  .toolbar {
    padding: 0 12px;
  }

  .in-bar {
    display: none;
  }

  .in-menu {
    display: flex;
  }
}
</style>

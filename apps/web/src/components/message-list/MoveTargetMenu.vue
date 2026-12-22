<script setup lang="ts">
import type { MessageSummaryDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { useMessageActions } from '../../composables/use-message-actions.ts';
import { getFolderIcon, getFolderLabel } from '../../constants/mail-views.ts';
import { useFolderStore } from '../../stores/folder-store.ts';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';

const { messages } = defineProps<{ messages: MessageSummaryDto[]; placement?: 'bottom-start' | 'bottom-end' }>();
const emit = defineEmits<{ moved: [] }>();

const folders = useFolderStore();
const actions = useMessageActions();

const messageIds = computed(() => messages.map(({ id }) => id));
/** 邮件不能跨账户移动：来自多个账户时只提供归档、收件箱等通用去处 */
const commonAccountId = computed(() => {
  const accountIds = new Set(messages.map(({ accountId }) => accountId));
  return accountIds.size === 1 ? (messages[0]?.accountId ?? null) : null;
});
const targetFolders = computed(() => {
  const currentFolderIds = new Set(messages.map(({ folderId }) => folderId));
  const isOnlyCurrentFolder = (folderId: number): boolean => currentFolderIds.size === 1 && currentFolderIds.has(folderId);
  return (folders.foldersByAccount.get(commonAccountId.value ?? '') ?? []).filter(
    ({ id, role }) => role !== 'drafts' && role !== 'sent' && role !== 'flagged' && !isOnlyCurrentFolder(id),
  );
});

function moveToFolder(folderId: number): void {
  void actions.moveToFolder(messageIds.value, folderId);
  emit('moved');
}

function moveToRole(role: 'inbox' | 'archive' | 'junk' | 'trash'): void {
  void actions.moveToRole(messageIds.value, role);
  emit('moved');
}
</script>

<template>
  <BaseMenu label="移动到" :placement="placement ?? 'bottom-start'">
    <template #trigger="{ toggle, isOpen }">
      <BaseIconButton icon="folder-simple" label="移动到…" :is-active="isOpen" @click="toggle" />
    </template>
    <template v-if="commonAccountId">
      <BaseMenuItem v-for="folder in targetFolders" :key="folder.id" :icon="getFolderIcon(folder.role)" @click="moveToFolder(folder.id)">
        {{ getFolderLabel(folder) }}
      </BaseMenuItem>
    </template>
    <template v-else>
      <BaseMenuItem icon="tray" @click="moveToRole('inbox')">收件箱</BaseMenuItem>
      <BaseMenuItem icon="archive" @click="moveToRole('archive')">归档</BaseMenuItem>
      <BaseMenuItem icon="warning-octagon" @click="moveToRole('junk')">垃圾邮件</BaseMenuItem>
      <BaseMenuItem icon="trash" @click="moveToRole('trash')">已删除</BaseMenuItem>
    </template>
  </BaseMenu>
</template>

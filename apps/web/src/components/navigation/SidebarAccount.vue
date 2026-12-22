<script setup lang="ts">
import type { AccountDto, FolderDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { getFolderIcon, getFolderLabel } from '../../constants/mail-views.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseSpinner from '../base/BaseSpinner.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';
import SidebarItem from './SidebarItem.vue';

const isExpanded = defineModel<boolean>('expanded', { required: true });
const { account, folders, isCompact } = defineProps<{
  account: AccountDto;
  folders: FolderDto[];
  isCompact: boolean;
}>();

const route = useRoute();

const inboxUnreadCount = computed(() => folders.find(({ role }) => role === 'inbox')?.unreadCount ?? 0);
const isAccountActive = computed(() => route.name === 'mail' && route.query.account === account.id);
const activeFolderId = computed(() => (route.name === 'folder' ? Number(route.params.folderId) : null));

/** 收件箱直接由账户这一行代表；其余文件夹只在展开后显示 */
const nestedFolders = computed(() => folders.filter(({ role }) => role !== 'inbox'));
const isFolderActive = computed(() => nestedFolders.value.some(({ id }) => id === activeFolderId.value));

const statusDescription = computed(() => {
  switch (account.status) {
    case 'connecting':
      return '正在连接';
    case 'syncing':
      return '正在同步';
    case 'offline':
      return account.failure?.message ?? '暂时离线';
    case 'auth-required':
      return account.failure?.message ?? '需要重新登录';
    case 'online':
      return '';
  }
  return '';
});
const tooltip = computed(() => [account.email, statusDescription.value].filter(Boolean).join(' · '));

/** 垃圾邮件与草稿不提示未读，减少无谓的打扰 */
function getFolderCount({ role, unreadCount, totalCount }: FolderDto): number {
  if (role === 'drafts') {
    return totalCount;
  }
  return role === 'junk' || role === 'trash' || role === 'sent' ? 0 : unreadCount;
}
</script>

<template>
  <li>
    <SidebarItem
      :to="{ name: 'mail', params: { scope: 'inbox' }, query: { account: account.id } }"
      :label="isCompact ? tooltip : account.email"
      :count="inboxUnreadCount"
      :is-active="isAccountActive"
      :is-compact="isCompact"
    >
      <template #leading>
        <span v-tooltip="isCompact ? '' : tooltip" class="stamp">
          <ProviderStamp :provider-id="account.providerId" :width="21" />
          <span v-if="account.status === 'auth-required'" class="badge is-danger"><BaseIcon name="warning" :size="12" /></span>
          <span v-else-if="account.status === 'offline'" class="badge"><BaseIcon name="wifi-slash" :size="12" /></span>
          <span v-else-if="account.status !== 'online'" class="badge"><BaseSpinner :size="10" /></span>
        </span>
      </template>
      <template #trailing>
        <button
          v-if="!isCompact && nestedFolders.length > 0"
          class="caret"
          :class="{ 'is-expanded': isExpanded }"
          type="button"
          :aria-label="isExpanded ? '收起文件夹' : '展开文件夹'"
          :aria-expanded="isExpanded"
          @click.prevent.stop="isExpanded = !isExpanded"
        >
          <BaseIcon name="caret-right" :size="13" />
        </button>
      </template>
    </SidebarItem>
    <Transition name="unfold">
      <div v-if="(isExpanded || isFolderActive) && !isCompact" class="unfold">
        <ul class="folders">
          <li v-for="folder in nestedFolders" :key="folder.id">
            <SidebarItem
              :to="{ name: 'folder', params: { folderId: folder.id } }"
              :label="getFolderLabel(folder)"
              :icon="getFolderIcon(folder.role)"
              :count="getFolderCount(folder)"
              :depth="folder.depth"
              :is-active="folder.id === activeFolderId"
              is-nested
            />
          </li>
        </ul>
      </div>
    </Transition>
  </li>
</template>

<style scoped>
.stamp {
  position: relative;
  display: flex;
  flex: none;
  justify-content: center;
}

.badge {
  position: absolute;
  right: -6px;
  bottom: -5px;
  display: grid;
  width: 16px;
  height: 16px;
  place-items: center;
  border-radius: 50%;
  background: var(--surface-sidebar);
  color: var(--text-on-sidebar);
}

/* 有的涂装本身就是红色，警示用白底才跳得出来 */
.badge.is-danger {
  background: #ffffff;
  color: #b3261e;
  box-shadow: 0 0 0 1.5px var(--surface-sidebar);
}

.caret {
  display: grid;
  flex: none;
  width: 20px;
  height: 20px;
  margin-right: -4px;
  place-items: center;
  border-radius: var(--radius-small);
  /* 跟随所在行的文字颜色：涂装上是白色，选中的白底上是机身色 */
  color: inherit;
  transition: rotate var(--duration-spring) var(--ease-spring);
}

.caret:hover {
  background: color-mix(in srgb, currentcolor 20%, transparent);
}

.caret:focus-visible {
  box-shadow: inset 0 0 0 2px currentcolor;
}

.caret.is-expanded {
  rotate: 90deg;
}

.unfold {
  display: grid;
  grid-template-rows: 1fr;
}

.folders {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1px;
  min-height: 0;
  padding: 2px 0 6px;
}

.unfold-enter-active,
.unfold-leave-active {
  transition:
    grid-template-rows var(--duration-normal) var(--ease-out),
    opacity var(--duration-normal);
}

.unfold-enter-active .folders,
.unfold-leave-active .folders {
  overflow: hidden;
}

.unfold-enter-from,
.unfold-leave-to {
  grid-template-rows: 0fr;
  opacity: 0;
}
</style>

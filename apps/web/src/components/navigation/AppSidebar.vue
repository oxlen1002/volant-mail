<script setup lang="ts">
import { PRODUCT_LATIN_NAME, PRODUCT_NAME } from '@volant/shared/brand';
import type { Preferences } from '@volant/shared/contracts';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useGlidingIndicator } from '../../composables/use-gliding-indicator.ts';
import { useLayout } from '../../composables/use-layout.ts';
import type { ActiveLivery } from '../../constants/liveries.ts';
import { useNow } from '../../composables/use-now.ts';
import { useSidebarDrawer } from '../../composables/use-sidebar-drawer.ts';
import { transitionTheme } from '../../composables/use-theme.ts';
import type { IconName } from '../../constants/icons.ts';
import { MAIL_VIEWS, type UnifiedScope } from '../../constants/mail-views.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useComposerStore } from '../../stores/composer-store.ts';
import { useConnectionStore } from '../../stores/connection-store.ts';
import { useDraftStore } from '../../stores/draft-store.ts';
import { useFolderStore } from '../../stores/folder-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { formatRelativeTime } from '../../utils/date-format.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseScrollArea from '../base/BaseScrollArea.vue';
import BrandMark from '../brand/BrandMark.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';
import ComposeButton from './ComposeButton.vue';
import LiveryCoat from './LiveryCoat.vue';
import SidebarAccount from './SidebarAccount.vue';
import SidebarItem from './SidebarItem.vue';

const EXPANDED_STORAGE_KEY = 'volant-expanded-accounts';
const THEME_CYCLE: Record<Preferences['theme'], { next: Preferences['theme']; icon: IconName; label: string }> = {
  system: { next: 'light', icon: 'circle-half', label: '外观：跟随系统' },
  light: { next: 'dark', icon: 'sun', label: '外观：浅色' },
  dark: { next: 'system', icon: 'moon', label: '外观：深色' },
};

defineProps<{ livery: ActiveLivery }>();

const route = useRoute();
const now = useNow();
const accounts = useAccountStore();
const composer = useComposerStore();
const connection = useConnectionStore();
const drafts = useDraftStore();
const folders = useFolderStore();
const preferences = usePreferenceStore();
const { mode } = useLayout();
const { isDrawerOpen } = useSidebarDrawer();

const isCompact = computed(() => mode.value === 'medium');
const themeOption = computed(() => THEME_CYCLE[preferences.preferences.theme]);

const expandedAccountIds = ref(new Set(JSON.parse(localStorage.getItem(EXPANDED_STORAGE_KEY) ?? '[]') as string[]));

function setExpanded(accountId: string, isExpanded: boolean): void {
  expandedAccountIds.value[isExpanded ? 'add' : 'delete'](accountId);
  localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...expandedAccountIds.value]));
}

function getViewCount(scope: UnifiedScope): number {
  switch (scope) {
    case 'inbox':
      return folders.inboxUnreadCount;
    case 'drafts':
      return drafts.drafts.length;
    default:
      return 0;
  }
}

function isViewActive(scope: UnifiedScope): boolean {
  return route.name === 'mail' && route.params.scope === scope && !route.query.account;
}

const syncDescription = computed(() => {
  if (!connection.isServiceConnected) {
    return '后台服务已断开';
  }
  if (accounts.isSynchronizing) {
    return '正在同步…';
  }
  const syncTimes = accounts.accounts.map(({ lastSyncedAt }) => lastSyncedAt ?? 0);
  const lastSyncedAt = Math.max(0, ...syncTimes);
  return lastSyncedAt > 0 ? `${formatRelativeTime(lastSyncedAt, now.value)}同步` : '尚未同步';
});

/** 白色底块在各个去处之间滑动 */
const destinations = useTemplateRef<HTMLElement>('destinations');
const indicator = useGlidingIndicator({
  container: destinations,
  selector: '[aria-current="page"]',
  sources: [() => route.fullPath, isCompact, () => accounts.accounts.length, () => [...expandedAccountIds.value]],
});

/** 新主题从按钮所在的位置像墨水一样扩散开 */
function cycleTheme(event: MouseEvent): void {
  void transitionTheme(event, async () => {
    void preferences.update({ theme: themeOption.value.next });
    await nextTick();
  });
}

// 抽屉只用于挑选去处，跳转后自动收起
watch(() => route.fullPath, () => (isDrawerOpen.value = false));
</script>

<template>
  <aside class="sidebar" :class="{ 'is-compact': isCompact }">
    <LiveryCoat :active="livery" />
    <AirmailStripe class="sync-stripe" :class="{ 'is-visible': accounts.isSynchronizing }" :is-flowing="accounts.isSynchronizing" />
    <header class="brand">
      <BrandMark variant="glyph" :size="isCompact ? 28 : 32" />
      <template v-if="!isCompact">
        <p class="wordmark">
          <strong>{{ PRODUCT_NAME }}</strong>
          <small>{{ PRODUCT_LATIN_NAME }}</small>
        </p>
        <BaseIconButton
          class="on-livery"
          icon="arrows-clockwise"
          :label="`${syncDescription}，点击立即同步`"
          :size="32"
          :icon-size="18"
          :is-loading="accounts.isSynchronizing"
          @click="accounts.synchronizeAll()"
        />
      </template>
    </header>

    <ComposeButton :is-compact="isCompact" @click="composer.openNew()" />

    <BaseScrollArea class="navigation">
      <div ref="destinations" class="destinations">
        <span
          class="indicator"
          :class="{ 'is-ready': indicator.isReady, 'is-visible': indicator.isVisible }"
          :style="{ width: `${indicator.width}px`, height: `${indicator.height}px`, transform: `translate(${indicator.left}px, ${indicator.top}px)` }"
          aria-hidden="true"
        />
        <nav aria-label="邮件视图">
          <ul class="views">
            <li v-for="view in MAIL_VIEWS" :key="view.scope">
              <SidebarItem
                :to="{ name: 'mail', params: { scope: view.scope } }"
                :label="view.label"
                :icon="view.icon"
                :count="getViewCount(view.scope)"
                :is-count-important="view.scope === 'inbox'"
                :is-active="isViewActive(view.scope)"
                :is-compact="isCompact"
                :landmark="`view-${view.scope}`"
              />
            </li>
          </ul>
        </nav>
        <nav aria-label="邮箱账户">
          <h2 v-if="!isCompact" class="section-title">
            邮箱
            <RouterLink v-tooltip="'添加邮箱'" class="add-account" :to="{ name: 'setup' }" aria-label="添加邮箱">
              <BaseIcon name="plus" :size="13" />
            </RouterLink>
          </h2>
          <hr v-else />
          <ul class="accounts">
            <SidebarAccount
              v-for="account in accounts.accounts"
              :key="account.id"
              :account="account"
              :folders="folders.foldersByAccount.get(account.id) ?? []"
              :is-compact="isCompact"
              :expanded="expandedAccountIds.has(account.id)"
              @update:expanded="setExpanded(account.id, $event)"
            />
            <li v-if="isCompact">
              <RouterLink v-tooltip="'添加邮箱'" class="add-account" :to="{ name: 'setup' }" aria-label="添加邮箱"><BaseIcon name="plus" :size="15" /></RouterLink>
            </li>
          </ul>
        </nav>
      </div>
    </BaseScrollArea>

    <footer>
      <RouterLink v-tooltip="isCompact ? '设置' : ''" class="settings" :class="{ 'is-active': route.name === 'settings' }" :to="{ name: 'settings' }" :aria-label="isCompact ? '设置' : undefined">
        <BaseIcon name="gear-six" :size="18" />
        <span v-if="!isCompact">设置</span>
      </RouterLink>
      <BaseIconButton class="on-livery porthole" :icon="themeOption.icon" :label="themeOption.label" :size="36" @click="cycleTheme" />
    </footer>
  </aside>
</template>

<style scoped>
.sidebar {
  position: relative;
  z-index: 1;
  display: flex;
  flex: none;
  flex-direction: column;
  width: 252px;
  height: 100%;
  isolation: isolate;
  background: var(--surface-sidebar);
  color: var(--text-on-sidebar);
}

.sync-stripe {
  --stripe-first: var(--livery-stripe-first);
  --stripe-second: #ffffff;
  --stripe-height: 5px;

  position: absolute;
  inset: 0 0 auto;
  opacity: 0;
  transform: translateY(-100%);
  transition:
    opacity var(--duration-normal),
    transform var(--duration-normal) var(--ease-out);
}

.sync-stripe.is-visible {
  opacity: 1;
  transform: none;
}

.brand {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 72px;
  padding: 0 12px 0 18px;
}

.wordmark {
  display: grid;
  flex: 1;
  gap: 4px;
  line-height: 1;
}

.wordmark strong {
  font: 900 23px/1 var(--font-display);
  letter-spacing: 0.1em;
}

.wordmark small {
  color: var(--text-on-sidebar-soft);
  font: 600 10.5px/1 var(--font-postal);
  letter-spacing: 0.2em;
  text-transform: uppercase;
}

.on-livery {
  color: var(--text-on-sidebar-soft);
}

.on-livery:hover:not(:disabled) {
  background: rgb(255 255 255 / 14%);
  color: var(--text-on-sidebar);
}

.on-livery:active:not(:disabled) {
  background: rgb(255 255 255 / 22%);
}

.on-livery:focus-visible {
  border-radius: var(--radius-medium);
  box-shadow: inset 0 0 0 2px var(--text-on-sidebar);
}

/* 压在机尾饰带上的一扇舷窗，图标不会被条纹淹没 */
.porthole,
.porthole:hover:not(:disabled) {
  border-radius: 50%;
  background: var(--surface-sidebar);
  color: var(--text-on-sidebar);
  box-shadow: 0 0 0 2px rgb(255 255 255 / 72%);
}

.porthole:hover:not(:disabled) {
  box-shadow: 0 0 0 3px #ffffff;
}

.navigation {
  /* 滚动条画在涂装上，用白色才看得见 */
  --scroll-thumb: rgb(255 255 255 / 34%);
  --scroll-thumb-active: rgb(255 255 255 / 56%);

  flex: 1;
}

.destinations {
  position: relative;
}

.indicator {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: var(--radius-medium);
  background: #ffffff;
  opacity: 0;
  pointer-events: none;
}

.indicator.is-visible {
  opacity: 1;
}

.indicator.is-ready {
  transition:
    transform var(--duration-spring) var(--ease-glide),
    width var(--duration-normal) var(--ease-out),
    height var(--duration-normal) var(--ease-out),
    opacity var(--duration-normal);
}

.navigation nav {
  padding: 0 14px;
}

.views,
.accounts {
  display: grid;
  /* 长邮箱地址应当省略，而不是把整行撑宽 */
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
}

.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 20px 0 6px;
  padding: 0 4px 0 11px;
  color: var(--text-on-sidebar-soft);
  font-size: 12px;
  font-weight: 600;
}

.add-account {
  display: grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: var(--radius-small);
  color: var(--text-on-sidebar-soft);
  transition:
    background-color var(--duration-quick),
    rotate var(--duration-spring) var(--ease-spring);
}

.add-account:hover {
  background: rgb(255 255 255 / 16%);
  color: var(--text-on-sidebar);
  rotate: 90deg;
}

.add-account:focus-visible {
  box-shadow: inset 0 0 0 2px var(--text-on-sidebar);
}

.accounts {
  padding-bottom: 16px;
}

footer {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px 14px;
}

.settings {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 11px;
  height: 36px;
  padding: 0 11px;
  border-radius: var(--radius-medium);
  color: var(--text-on-sidebar);
  text-decoration: none;
  transition: background-color var(--duration-quick);
}

.settings .icon {
  transition: rotate var(--duration-spring) var(--ease-spring);
}

.settings:hover {
  background: rgb(255 255 255 / 14%);
}

.settings:hover .icon {
  rotate: 90deg;
}

.settings:focus-visible {
  border-radius: var(--radius-medium);
  box-shadow: inset 0 0 0 2px var(--text-on-sidebar);
}

.settings.is-active {
  background: #ffffff;
  color: var(--surface-sidebar);
  font-weight: 650;
}

/* 子组件的根元素也带有 is-compact，这里只针对侧栏自身 */
.sidebar.is-compact {
  width: 68px;
}

.sidebar:focus-visible {
  border-radius: 0;
  box-shadow: none;
}

.is-compact .brand {
  justify-content: center;
  padding: 0;
}

.is-compact .navigation nav {
  padding: 0;
}

.is-compact :is(.views, .accounts) {
  justify-items: center;
}

.is-compact .add-account {
  width: 44px;
  height: 38px;
}

.is-compact hr {
  width: 28px;
  margin: 12px auto;
  border: 0;
  border-top: 1px solid rgb(255 255 255 / 34%);
}

.is-compact footer {
  flex-direction: column;
}

.is-compact .settings {
  flex: none;
  justify-content: center;
  width: 44px;
  padding: 0;
}
</style>

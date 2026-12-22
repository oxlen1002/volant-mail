<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import { computed, nextTick, onMounted, ref, useTemplateRef, watch, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDesktopRequests } from '../composables/use-desktop-requests.ts';
import { useLayout } from '../composables/use-layout.ts';
import { useActiveLivery } from '../composables/use-livery.ts';
import { useMotion } from '../composables/use-motion.ts';
import { useServerEvents } from '../composables/use-server-events.ts';
import { useShortcuts } from '../composables/use-shortcuts.ts';
import { useSidebarDrawer } from '../composables/use-sidebar-drawer.ts';
import { useTheme } from '../composables/use-theme.ts';
import { DEFAULT_ROUTE } from '../router/index.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { useAiStore } from '../stores/ai-store.ts';
import { useComposerStore } from '../stores/composer-store.ts';
import { useFolderStore } from '../stores/folder-store.ts';
import { usePreferenceStore } from '../stores/preference-store.ts';
import { prefetchLazyComponents } from '../utils/lazy-component.ts';
import DispatchFlight from './composer/DispatchFlight.vue';
import { AiSetupDialog, CommandPalette, ComposerWindow } from './lazy-components.ts';
import AppSidebar from './navigation/AppSidebar.vue';
import ConfirmDialog from './overlay/ConfirmDialog.vue';
import ServiceBanner from './overlay/ServiceBanner.vue';
import ToastStack from './overlay/ToastStack.vue';

const route = useRoute();
const router = useRouter();
const accounts = useAccountStore();
const ai = useAiStore();
const composer = useComposerStore();
const folders = useFolderStore();
const preferences = usePreferenceStore();
const { mode } = useLayout();
const { theme } = useTheme();
const { motion } = useMotion();
const livery = useActiveLivery();
const { isDrawerOpen } = useSidebarDrawer();

const sidebar = useTemplateRef<{ $el: HTMLElement }>('sidebar');
const isPaletteOpen = ref(false);
const isSetupPage = computed(() => route.name === 'setup');

useServerEvents();
useDesktopRequests();
onMounted(prefetchLazyComponents);
useShortcuts({
  'mod+k': () => (isPaletteOpen.value = !isPaletteOpen.value),
  c: () => void composer.openNew(),
});

watchEffect(() => (theme.value = preferences.preferences.theme));
watchEffect(() => (motion.value = preferences.preferences.motion));

/** 任务栏与标题上直接看到未读数量 */
watchEffect(() => {
  const unreadCount = folders.inboxUnreadCount;
  document.title = unreadCount > 0 ? `(${unreadCount}) ${PRODUCT_NAME}` : PRODUCT_NAME;
  if (unreadCount > 0) {
    navigator.setAppBadge?.(unreadCount).catch(() => undefined);
  } else {
    navigator.clearAppBadge?.().catch(() => undefined);
  }
});

let drawerOpener: Element | null = null;

/** 抽屉打开后把焦点移进去，让 Tab 与 Esc 作用于抽屉而不是背后的列表；收起后还给打开它的按钮 */
watch(isDrawerOpen, async (isOpen) => {
  if (!isOpen) {
    (drawerOpener as HTMLElement | null)?.focus({ preventScroll: true });
    return;
  }
  drawerOpener = document.activeElement;
  await nextTick();
  sidebar.value?.$el.focus();
});

/** 正在看的文件夹或邮箱已经不在了：可能刚被移除，也可能是上次看过、这次打开时已经没有 */
const isMailboxMissing = computed(() => {
  if (route.name === 'folder') {
    return !folders.folderById.has(Number(route.params.folderId));
  }
  const { account } = route.query;
  return route.name === 'mail' && typeof account === 'string' && !accounts.accountById.has(account);
});
watch(
  isMailboxMissing,
  (isMissing) => {
    if (isMissing) {
      void router.replace(DEFAULT_ROUTE);
    }
  },
  { immediate: true },
);

/** 还没有任何邮箱时，先引导添加 */
watch(
  () => accounts.accounts.length === 0 && !isSetupPage.value && route.name !== 'settings' && route.matched.length > 0,
  (shouldSetUp) => {
    if (shouldSetUp) {
      void router.replace({ name: 'setup' });
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="shell" :class="{ 'is-drawer-open': isDrawerOpen }">
    <template v-if="!isSetupPage">
      <AppSidebar ref="sidebar" :livery="livery" :class="{ 'is-drawer': mode === 'narrow' }" tabindex="-1" @keydown.esc.stop="isDrawerOpen = false" />
      <div v-if="mode === 'narrow' && isDrawerOpen" class="drawer-backdrop" @click="isDrawerOpen = false" />
    </template>
    <main><RouterView /></main>

    <!-- 寄出时写信窗收成一枚信封，普通关闭则落回窗口底边；样式写在写信窗里 -->
    <Transition :name="composer.dispatch ? 'composer-seal' : 'composer'">
      <ComposerWindow v-if="composer.isOpen" :key="composer.draftId ?? ''" />
    </Transition>
    <DispatchFlight />
    <CommandPalette v-if="isPaletteOpen" @close="isPaletteOpen = false" />
    <AiSetupDialog v-if="ai.setupRequest" />
    <ConfirmDialog />
    <ToastStack />
    <ServiceBanner />
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  height: 100%;
}

main {
  flex: 1;
  min-width: 0;
  height: 100%;
}

.is-drawer {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 15;
  width: min(280px, 84vw);
  box-shadow: var(--shadow-overlay);
  transform: translateX(-102%);
  visibility: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    visibility var(--duration-normal);
}

.is-drawer-open .is-drawer {
  transform: none;
  visibility: visible;
  /* 立即可见才能接收焦点；收起时仍等动画结束再隐藏 */
  transition: transform var(--duration-normal) var(--ease-out);
}

.drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 14;
  background: light-dark(rgb(11 18 48 / 34%), rgb(0 0 0 / 54%));
}
</style>

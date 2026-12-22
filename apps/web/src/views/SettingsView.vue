<script setup lang="ts">
import { computed, useTemplateRef, type Component } from 'vue';
import { useRoute } from 'vue-router';
import BaseIcon from '../components/base/BaseIcon.vue';
import BaseIconButton from '../components/base/BaseIconButton.vue';
import BaseScrollArea from '../components/base/BaseScrollArea.vue';
import AboutSettings from '../components/settings/AboutSettings.vue';
import AccountSettings from '../components/settings/AccountSettings.vue';
import AiSettings from '../components/settings/AiSettings.vue';
import GeneralSettings from '../components/settings/GeneralSettings.vue';
import NetworkSettings from '../components/settings/NetworkSettings.vue';
import ShortcutSettings from '../components/settings/ShortcutSettings.vue';
import { useGlidingIndicator } from '../composables/use-gliding-indicator.ts';
import { useLayout } from '../composables/use-layout.ts';
import { useSidebarDrawer } from '../composables/use-sidebar-drawer.ts';
import type { IconName } from '../constants/icons.ts';

interface SettingsSection {
  id: string;
  label: string;
  icon: IconName;
  component: Component;
}

const GENERAL_SECTION: SettingsSection = { id: 'general', label: '通用', icon: 'sliders-horizontal', component: GeneralSettings };
const SECTIONS: readonly SettingsSection[] = [
  GENERAL_SECTION,
  { id: 'accounts', label: '账户与签名', icon: 'envelope-simple', component: AccountSettings },
  { id: 'ai', label: 'AI 助手', icon: 'sparkle', component: AiSettings },
  { id: 'network', label: '网络', icon: 'globe', component: NetworkSettings },
  { id: 'shortcuts', label: '快捷键', icon: 'keyboard', component: ShortcutSettings },
  { id: 'about', label: '关于', icon: 'info', component: AboutSettings },
];

const route = useRoute();
const { isSingleColumn } = useLayout();
const { isDrawerOpen } = useSidebarDrawer();
const activeSection = computed(() => SECTIONS.find(({ id }) => id === route.params.section) ?? GENERAL_SECTION);

const navigation = useTemplateRef<HTMLElement>('navigation');
const indicator = useGlidingIndicator({ container: navigation, selector: '[aria-current="page"]', sources: [activeSection] });
</script>

<template>
  <BaseScrollArea class="settings">
    <div class="page">
      <header>
        <BaseIconButton v-if="isSingleColumn" icon="sidebar-simple" label="打开侧栏" @click="isDrawerOpen = true" />
        <h1>设置</h1>
      </header>
      <div class="columns">
        <nav ref="navigation" aria-label="设置分类">
          <span
            class="indicator"
            :class="{ 'is-ready': indicator.isReady, 'is-visible': indicator.isVisible }"
            :style="{ width: `${indicator.width}px`, height: `${indicator.height}px`, transform: `translate(${indicator.left}px, ${indicator.top}px)` }"
            aria-hidden="true"
          />
          <RouterLink
            v-for="section in SECTIONS"
            :key="section.id"
            :to="{ name: 'settings', params: { section: section.id } }"
            :class="{ 'is-active': section.id === activeSection.id }"
            :aria-current="section.id === activeSection.id ? 'page' : undefined"
          >
            <BaseIcon :name="section.icon" :size="17" />{{ section.label }}
          </RouterLink>
        </nav>
        <Transition name="section" mode="out-in">
          <main :key="activeSection.id">
            <h2>{{ activeSection.label }}</h2>
            <component :is="activeSection.component" />
          </main>
        </Transition>
      </div>
    </div>
  </BaseScrollArea>
</template>

<style scoped>
.settings {
  height: 100%;
}

.page {
  max-width: 980px;
  margin: 0 auto;
  padding: 30px 36px 64px;
}

header {
  display: flex;
  align-items: center;
  gap: 8px;
}

h1 {
  font: 900 40px/1.25 var(--font-display);
}

.columns {
  display: grid;
  grid-template-columns: 178px minmax(0, 1fr);
  gap: 52px;
  margin-top: 24px;
}

nav {
  position: relative;
  display: grid;
  gap: 3px;
  align-content: start;
}

.indicator {
  position: absolute;
  top: 0;
  left: 0;
  border-radius: var(--radius-medium);
  background: var(--accent);
  opacity: 0;
}

.indicator.is-visible {
  opacity: 1;
}

.indicator.is-ready {
  transition:
    transform var(--duration-spring) var(--ease-glide),
    width var(--duration-normal) var(--ease-out);
}

nav a {
  position: relative;
  display: flex;
  align-items: center;
  gap: 11px;
  height: 38px;
  padding: 0 13px;
  border-radius: var(--radius-medium);
  color: var(--text-secondary);
  font-weight: 560;
  text-decoration: none;
  transition: color var(--duration-normal);
}

nav a:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

nav .is-active,
nav .is-active:hover {
  background: none;
  color: var(--text-on-accent);
  font-weight: 700;
}

h2 {
  font: 850 24px/38px var(--font-display);
}

.section-enter-active {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-slow) var(--ease-out);
}

.section-leave-active {
  transition: opacity 90ms;
}

.section-enter-from {
  opacity: 0;
  transform: translateY(22px);
}

.section-leave-to {
  opacity: 0;
}

@media (max-width: 880px) {
  .page {
    padding: 18px 16px 40px;
  }

  h1 {
    font-size: 30px;
  }

  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    margin-top: 10px;
  }

  nav {
    display: flex;
    overflow-x: auto;
    scrollbar-width: none;
  }

  nav a {
    flex: none;
  }
}
</style>

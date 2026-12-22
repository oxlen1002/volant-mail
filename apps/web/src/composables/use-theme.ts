import type { Preferences } from '@volant/shared/contracts';
import { computed, readonly, ref, watch, type ComputedRef, type Ref } from 'vue';
import { readEasing, useMotion } from './use-motion.ts';

/** 与 public/theme-boot.js 约定的键名：在脚本加载前就套用上次的主题，避免闪白 */
const THEME_STORAGE_KEY = 'volant-theme';

const systemDarkMedia = window.matchMedia('(prefers-color-scheme: dark)');
const isSystemDark = ref(systemDarkMedia.matches);
systemDarkMedia.addEventListener('change', ({ matches }) => (isSystemDark.value = matches));

const theme = ref<Preferences['theme']>('system');
const isDark = computed(() => (theme.value === 'system' ? isSystemDark.value : theme.value === 'dark'));

function applyTheme(): void {
  const root = document.documentElement;
  if (theme.value === 'system') {
    delete root.dataset.theme;
    localStorage.removeItem(THEME_STORAGE_KEY);
  } else {
    root.dataset.theme = theme.value;
    localStorage.setItem(THEME_STORAGE_KEY, theme.value);
  }
  syncTitleBarColor();
}

/** 窗口标题栏跟随侧栏颜色，与界面连成一体；主题或涂装变化后都要重新同步 */
export function syncTitleBarColor(): void {
  const titleBarColor = getComputedStyle(document.documentElement).getPropertyValue('--surface-sidebar').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', titleBarColor);
}

const THEME_REVEAL_MS = 620;

/**
 * 切换主题时，新主题从点击的位置以圆形扩散开。
 * 用浏览器自带的视图过渡完成，只在切换的瞬间有两张截图参与合成，平时没有任何开销。
 */
export async function transitionTheme({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>, apply: () => Promise<void>): Promise<void> {
  const root = document.documentElement;
  if (useMotion().isMotionReduced.value || !document.startViewTransition) {
    await apply();
    return;
  }
  root.dataset.transition = 'theme';
  const transition = document.startViewTransition(apply);
  try {
    await transition.ready;
    const radius = Math.hypot(Math.max(clientX, innerWidth - clientX), Math.max(clientY, innerHeight - clientY));
    root.animate(
      { clipPath: [`circle(0 at ${clientX}px ${clientY}px)`, `circle(${radius}px at ${clientX}px ${clientY}px)`] },
      { duration: THEME_REVEAL_MS, easing: readEasing('--ease-in-out'), pseudoElement: '::view-transition-new(root)' },
    );
    await transition.finished;
  } catch {
    // 窗口在后台时浏览器会跳过过渡，主题本身已经切换完成
  } finally {
    delete root.dataset.transition;
  }
}

watch([theme, isDark], applyTheme, { flush: 'sync' });

export function useTheme(): { theme: Ref<Preferences['theme']>; isDark: ComputedRef<boolean>; isSystemDark: Readonly<Ref<boolean>> } {
  return { theme, isDark, isSystemDark: readonly(isSystemDark) };
}

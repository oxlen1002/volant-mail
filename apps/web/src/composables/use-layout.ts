import { computed, readonly, ref, type ComputedRef, type Ref } from 'vue';

/** 三种布局：wide 三栏；medium 侧栏收成图标；narrow 一次只显示一栏 */
export type LayoutMode = 'wide' | 'medium' | 'narrow';

const WIDE_QUERY = '(min-width: 1120px)';
const NARROW_QUERY = '(max-width: 759px)';

const wideMedia = window.matchMedia(WIDE_QUERY);
const narrowMedia = window.matchMedia(NARROW_QUERY);

function detectMode(): LayoutMode {
  if (narrowMedia.matches) {
    return 'narrow';
  }
  return wideMedia.matches ? 'wide' : 'medium';
}

const mode = ref<LayoutMode>(detectMode());
for (const media of [wideMedia, narrowMedia]) {
  media.addEventListener('change', () => (mode.value = detectMode()));
}

const isSingleColumn = computed(() => mode.value === 'narrow');

export function useLayout(): { mode: Readonly<Ref<LayoutMode>>; isSingleColumn: ComputedRef<boolean> } {
  return { mode: readonly(mode), isSingleColumn };
}

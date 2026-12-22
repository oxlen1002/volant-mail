import { ref, type Ref } from 'vue';

const isDrawerOpen = ref(false);

/** 窄窗口里侧栏以抽屉形式出现，由列表顶部的按钮打开 */
export function useSidebarDrawer(): { isDrawerOpen: Ref<boolean> } {
  return { isDrawerOpen };
}

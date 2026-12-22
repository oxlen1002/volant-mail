import type { RouteLocationNormalized } from 'vue-router';

const LAST_MAILBOX_STORAGE_KEY = 'volant-last-mailbox';
const MAILBOX_ROUTE_NAMES = new Set(['mail', 'folder']);

/** 记住正在看的列表，窗口关闭后再打开时回到原处 */
export function rememberMailbox({ name, fullPath }: Pick<RouteLocationNormalized, 'name' | 'fullPath'>): void {
  if (MAILBOX_ROUTE_NAMES.has(String(name))) {
    localStorage.setItem(LAST_MAILBOX_STORAGE_KEY, fullPath);
  }
}

/** 第一次使用时返回 null */
export function recallMailbox(): string | null {
  return localStorage.getItem(LAST_MAILBOX_STORAGE_KEY);
}

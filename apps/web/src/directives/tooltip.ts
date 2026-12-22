import type { Directive } from 'vue';

export interface TooltipContent {
  text: string;
  shortcut?: string | undefined;
}

const SHOW_DELAY_MS = 420;
const GAP = 7;
const VIEWPORT_MARGIN = 6;

const contentByElement = new WeakMap<HTMLElement, TooltipContent>();
let tooltip: HTMLElement | null = null;
let showTimer = 0;
let activeElement: HTMLElement | null = null;
let isTabbing = false;

document.addEventListener('keydown', (event) => (isTabbing = event.key === 'Tab'), { capture: true });

/** 全局只有一个提示元素；使用 popover 进入顶层，不会被对话框或滚动区域遮挡 */
function ensureTooltip(): HTMLElement {
  if (!tooltip?.isConnected) {
    tooltip = document.createElement('div');
    tooltip.className = 'tooltip';
    tooltip.popover = 'manual';
    tooltip.setAttribute('role', 'tooltip');
  }
  // 模态对话框之外的元素不可见，提示必须放进当前对话框内部
  const host = activeElement?.closest('dialog[open]') ?? document.body;
  if (tooltip.parentElement !== host) {
    host.append(tooltip);
  }
  return tooltip;
}

function show(element: HTMLElement): void {
  const content = contentByElement.get(element);
  if (!content?.text || !element.isConnected) {
    return;
  }
  activeElement = element;
  const panel = ensureTooltip();
  panel.replaceChildren(content.text);
  if (content.shortcut) {
    const shortcut = document.createElement('kbd');
    shortcut.textContent = content.shortcut;
    panel.append(shortcut);
  }
  panel.showPopover();
  const anchorRect = element.getBoundingClientRect();
  const { width, height } = panel.getBoundingClientRect();
  const hasRoomBelow = anchorRect.bottom + GAP + height < window.innerHeight - VIEWPORT_MARGIN;
  const left = Math.min(
    Math.max(VIEWPORT_MARGIN, anchorRect.left + (anchorRect.width - width) / 2),
    window.innerWidth - width - VIEWPORT_MARGIN,
  );
  panel.style.left = `${left}px`;
  panel.style.top = `${hasRoomBelow ? anchorRect.bottom + GAP : anchorRect.top - GAP - height}px`;
}

function hide(): void {
  clearTimeout(showTimer);
  activeElement = null;
  if (tooltip?.isConnected && tooltip.matches(':popover-open')) {
    tooltip.hidePopover();
  }
}

function scheduleShow(event: Event): void {
  const element = event.currentTarget as HTMLElement;
  clearTimeout(showTimer);
  showTimer = window.setTimeout(() => show(element), SHOW_DELAY_MS);
}

/** 菜单关闭后焦点会自动回到按钮上，那时不需要提示，浏览器也不允许同时弹出两层 */
function showForKeyboard(event: Event): void {
  const element = event.currentTarget as HTMLElement;
  if (isTabbing && element.matches(':focus-visible')) {
    show(element);
  }
}

/** 用法：v-tooltip="'归档'" 或 v-tooltip="{ text: '归档', shortcut: 'E' }" */
export const vTooltip: Directive<HTMLElement, TooltipContent | string> = {
  mounted(element, { value }) {
    contentByElement.set(element, typeof value === 'string' ? { text: value } : value);
    element.addEventListener('pointerenter', scheduleShow);
    element.addEventListener('pointerleave', hide);
    element.addEventListener('pointerdown', hide);
    element.addEventListener('focus', showForKeyboard);
    element.addEventListener('blur', hide);
  },
  updated(element, { value }) {
    contentByElement.set(element, typeof value === 'string' ? { text: value } : value);
  },
  beforeUnmount(element) {
    if (activeElement === element) {
      hide();
    }
    clearTimeout(showTimer);
  },
};

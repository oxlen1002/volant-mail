import { onBeforeUnmount, onMounted } from 'vue';

type ShortcutHandler = (event: KeyboardEvent) => void;

/**
 * 键名写法：单键如 `j`、`#`、`Delete`；组合键如 `mod+k`、`shift+j`。
 * mod 在 Windows 与 Linux 上是 Ctrl，在 macOS 上是 Command。
 */
export type ShortcutBindings = Readonly<Record<string, ShortcutHandler>>;

const EDITABLE_SELECTOR = 'input:not([type="checkbox"]), textarea, select, [contenteditable="true"]';
/** 打开这些界面时，背后的列表不应再响应按键 */
const BLOCKING_SELECTOR = 'dialog[open], [popover]:popover-open:not(.tooltip)';

function describeKey(event: KeyboardEvent): string {
  const isPrintable = event.key.length === 1;
  // 符号键本身已经体现了 Shift，例如 # 与 ?
  const hasMeaningfulShift = event.shiftKey && (!isPrintable || /[a-z]/i.test(event.key));
  return [
    (event.ctrlKey || event.metaKey) && 'mod',
    event.altKey && 'alt',
    hasMeaningfulShift && 'shift',
    isPrintable ? event.key.toLowerCase() : event.key,
  ]
    .filter(Boolean)
    .join('+');
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE_SELECTOR) !== null;
}

/** 在组件存续期间监听全局快捷键；输入文字时只响应组合键 */
export function useShortcuts(bindings: ShortcutBindings): void {
  function handleKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) {
      return;
    }
    const key = describeKey(event);
    const handler = bindings[key];
    if (!handler || document.querySelector(BLOCKING_SELECTOR)) {
      return;
    }
    if (isTyping(event.target) && !(key.startsWith('mod+') && key !== 'mod+a')) {
      return;
    }
    event.preventDefault();
    handler(event);
  }

  onMounted(() => window.addEventListener('keydown', handleKeydown));
  onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown));
}

/** 阅读区的正文位于 iframe 里，按键不会冒泡到页面，需要手动转发 */
export function forwardKeydown(event: KeyboardEvent): void {
  const forwardedEvent = new KeyboardEvent('keydown', {
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    bubbles: true,
    cancelable: true,
  });
  if (!window.dispatchEvent(forwardedEvent)) {
    event.preventDefault();
  }
}

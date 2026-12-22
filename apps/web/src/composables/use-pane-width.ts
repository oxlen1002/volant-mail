import { ref, type Ref } from 'vue';

interface PaneWidthOptions {
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
}

interface PaneResizer {
  width: Ref<number>;
  startResizing: (event: PointerEvent) => void;
  resizeBy: (delta: number) => void;
  reset: () => void;
}

/** 可拖动的栏宽，记在本机浏览器里 */
export function usePaneWidth({ storageKey, defaultWidth, minWidth, maxWidth }: PaneWidthOptions): PaneResizer {
  const clamp = (value: number): number => Math.min(maxWidth, Math.max(minWidth, value));
  const storedWidth = Number(localStorage.getItem(storageKey));
  const width = ref(storedWidth > 0 ? clamp(storedWidth) : defaultWidth);

  function persist(): void {
    localStorage.setItem(storageKey, String(Math.round(width.value)));
  }

  function startResizing(event: PointerEvent): void {
    const handle = event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const startWidth = width.value;
    const resize = (moveEvent: PointerEvent): void => {
      width.value = clamp(startWidth + moveEvent.clientX - startX);
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', resize);
    handle.addEventListener(
      'lostpointercapture',
      () => {
        handle.removeEventListener('pointermove', resize);
        persist();
      },
      { once: true },
    );
  }

  return {
    width,
    startResizing,
    resizeBy: (delta) => {
      width.value = clamp(width.value + delta);
      persist();
    },
    reset: () => {
      width.value = defaultWidth;
      persist();
    },
  };
}

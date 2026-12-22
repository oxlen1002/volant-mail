import { onBeforeUnmount, onMounted, reactive, watch, type Ref, type WatchSource } from 'vue';

export interface IndicatorBox {
  left: number;
  top: number;
  width: number;
  height: number;
  /** 首次定位直接就位，之后的变化才滑动过去 */
  isReady: boolean;
  isVisible: boolean;
}

interface GlidingIndicatorOptions {
  /** 选项的容器，需要是定位元素 */
  container: Readonly<Ref<HTMLElement | null>>;
  /** 选中项的选择器 */
  selector: string;
  /** 哪些数据变化后需要重新定位 */
  sources: WatchSource[];
}

/**
 * 选中项相对容器的位置。逐级累加布局偏移，而不是用屏幕坐标相减：
 * 对话框弹出时整体正在缩放，那一刻屏幕上的尺寸并不是最终尺寸。
 */
function measureWithin(container: HTMLElement, target: HTMLElement): Pick<IndicatorBox, 'left' | 'top' | 'width' | 'height'> {
  let left = 0;
  let top = 0;
  for (let element: HTMLElement | null = target; element && element !== container; element = element.offsetParent as HTMLElement | null) {
    left += element.offsetLeft;
    top += element.offsetTop;
  }
  return { left, top, width: target.offsetWidth, height: target.offsetHeight };
}

/** 选中标记在选项之间滑动，而不是在新位置凭空出现，让眼睛跟得上去处的变化 */
export function useGlidingIndicator({ container, selector, sources }: GlidingIndicatorOptions): IndicatorBox {
  const box = reactive<IndicatorBox>({ left: 0, top: 0, width: 0, height: 0, isReady: false, isVisible: false });
  let resizeObserver: ResizeObserver | null = null;

  function measure(): void {
    const target = container.value?.querySelector<HTMLElement>(selector);
    if (!container.value || !target) {
      box.isVisible = false;
      return;
    }
    const isFirstPlacement = !box.isVisible;
    Object.assign(box, measureWithin(container.value, target), { isVisible: true });
    if (isFirstPlacement) {
      box.isReady = false;
      requestAnimationFrame(() => (box.isReady = true));
    }
  }

  watch(sources, measure, { flush: 'post' });
  onMounted(() => {
    measure();
    resizeObserver = new ResizeObserver(measure);
    if (container.value) {
      resizeObserver.observe(container.value);
    }
  });
  onBeforeUnmount(() => resizeObserver?.disconnect());
  return box;
}

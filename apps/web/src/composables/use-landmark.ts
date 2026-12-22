import { onBeforeUnmount, onMounted, type ComponentPublicInstance, type Ref } from 'vue';

/**
 * 界面上的“地标”：会成为飞行动画起点或终点的元素，例如列表里的头像、写信窗、侧栏的“已发送”。
 * 起点和终点往往在两个互不相干的组件里，通过名字登记与查找，彼此不需要知道对方的结构。
 */
const landmarks = new Map<string, HTMLElement>();

export function useLandmark(getName: () => string | undefined, target: Readonly<Ref<HTMLElement | ComponentPublicInstance | null>>): void {
  let registeredName: string | undefined;
  let registeredElement: HTMLElement | undefined;

  onMounted(() => {
    registeredName = getName();
    registeredElement = target.value instanceof HTMLElement ? target.value : (target.value?.$el as HTMLElement | undefined);
    if (registeredName && registeredElement) {
      landmarks.set(registeredName, registeredElement);
    }
  });
  onBeforeUnmount(() => {
    // 同名的新元素可能已经先挂载好了，不能把它一起注销
    if (registeredName && landmarks.get(registeredName) === registeredElement) {
      landmarks.delete(registeredName);
    }
  });
}

/** 地标当前的位置；没有挂载或正处于隐藏状态时返回 null */
export function measureLandmark(name: string): DOMRect | null {
  const element = landmarks.get(name);
  if (!element?.checkVisibility({ visibilityProperty: true })) {
    return null;
  }
  const box = element.getBoundingClientRect();
  return box.width > 0 ? box : null;
}

export function getLandmark(name: string): HTMLElement | null {
  return landmarks.get(name) ?? null;
}

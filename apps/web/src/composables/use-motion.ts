import type { Preferences } from '@volant/shared/contracts';
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue';

/** 与 public/theme-boot.js 约定的键名：在脚本加载前就知道是否精简动画 */
const MOTION_STORAGE_KEY = 'volant-motion';

const reducedMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
const isSystemReduced = ref(reducedMotionMedia.matches);
reducedMotionMedia.addEventListener('change', ({ matches }) => (isSystemReduced.value = matches));

const motion = ref<Preferences['motion']>('system');
const isMotionReduced = computed(() => (motion.value === 'system' ? isSystemReduced.value : motion.value === 'reduced'));

watch(
  [motion, isMotionReduced],
  () => {
    document.documentElement.dataset.motion = isMotionReduced.value ? 'reduced' : 'full';
    localStorage.setItem(MOTION_STORAGE_KEY, motion.value);
  },
  { flush: 'sync', immediate: true },
);

export function useMotion(): { motion: Ref<Preferences['motion']>; isMotionReduced: ComputedRef<boolean> } {
  return { motion, isMotionReduced };
}

/** 读取设计变量里的缓动曲线，脚本驱动的动画与样式里的保持同一套节奏 */
export function readEasing(name: '--ease-out' | '--ease-in-out' | '--ease-spring' | '--ease-glide' | '--ease-stamp'): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'ease-out';
}

/**
 * 播放一次性动画，结束后完成。精简模式下直接完成，不播放。
 * 动画被打断（元素移除、重新触发）不算错误。
 */
export async function playOnce(element: Element | null | undefined, keyframes: Keyframe[] | PropertyIndexedKeyframes, options: KeyframeAnimationOptions): Promise<void> {
  if (!element || isMotionReduced.value) {
    return;
  }
  await element.animate(keyframes, options).finished.catch(() => undefined);
}

import { measureLandmark } from './use-landmark.ts';
import { playOnce, readEasing, useMotion } from './use-motion.ts';

const FLIGHT_DURATION_MS = 460;
/** 途中向上拱起的高度，让轨迹是一道弧线而不是直线平移 */
const ARC_HEIGHT_PX = 26;

let activeTraveler: HTMLElement | null = null;

/**
 * 让目标元素看起来是从某个地标飞过来的。飞行的是一个临时副本：
 * 两处各有自己的滚动裁切，直接移动目标元素会在半路被裁掉。
 */
export async function flyFromLandmark(landmarkName: string, target: HTMLElement | null | undefined): Promise<void> {
  const origin = measureLandmark(landmarkName);
  if (!origin || !target || useMotion().isMotionReduced.value) {
    return;
  }
  activeTraveler?.remove();
  const destination = target.getBoundingClientRect();
  const traveler = target.cloneNode(true) as HTMLElement;
  Object.assign(traveler.style, {
    position: 'fixed',
    zIndex: '30',
    top: `${destination.top}px`,
    left: `${destination.left}px`,
    pointerEvents: 'none',
    transformOrigin: '0 0',
  });
  document.body.append(traveler);
  activeTraveler = traveler;
  target.style.opacity = '0';

  const offsetX = origin.left - destination.left;
  const offsetY = origin.top - destination.top;
  const scale = origin.width / destination.width;
  await playOnce(
    traveler,
    [
      { transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`, easing: 'ease-in' },
      { transform: `translate(${offsetX * 0.42}px, ${offsetY * 0.42 - ARC_HEIGHT_PX}px) scale(1.16) rotate(-9deg)`, offset: 0.42, easing: readEasing('--ease-out') },
      { transform: 'none' },
    ],
    { duration: FLIGHT_DURATION_MS },
  );
  traveler.remove();
  if (activeTraveler === traveler) {
    activeTraveler = null;
  }
  target.style.opacity = '';
}

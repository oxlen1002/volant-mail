import { onScopeDispose, readonly, ref, type Ref } from 'vue';

const TICK_INTERVAL_MS = 30_000;

const now = ref(Date.now());
let subscriberCount = 0;
let timer = 0;

/** 全局共享的当前时间，让“今天”“3 分钟前”这类文字随时间自动更新 */
export function useNow(): Readonly<Ref<number>> {
  if (subscriberCount === 0) {
    now.value = Date.now();
    timer = window.setInterval(() => (now.value = Date.now()), TICK_INTERVAL_MS);
  }
  subscriberCount += 1;
  onScopeDispose(() => {
    subscriberCount -= 1;
    if (subscriberCount === 0) {
      clearInterval(timer);
    }
  });
  return readonly(now);
}

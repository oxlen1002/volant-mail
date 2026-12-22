import { type Component, defineAsyncComponent } from 'vue';
import { useToastStore } from '../stores/toast-store.ts';

/** 页面一直忙碌时，每个界面最迟也要在这个时间内取好 */
const PREFETCH_DEADLINE_MS = 4_000;

type ComponentLoader<TComponent extends Component> = () => Promise<{ default: TComponent }>;

const unfetchedLoaders: Array<ComponentLoader<Component>> = [];

/** 首屏用不到的界面单独打包，启动时不必下载和解析 */
export function defineLazyComponent<TComponent extends Component>(load: ComponentLoader<TComponent>): TComponent {
  unfetchedLoaders.push(load);
  return defineAsyncComponent<TComponent>({
    loader: load,
    onError: (error, _retry, fail) => {
      useToastStore().danger('这个界面没有加载出来，请关闭窗口后重新打开', { detail: error.message });
      fail();
    },
  });
}

/** 首屏就绪后趁空闲逐个取好：真正打开时没有等待，后台退出之后也仍然打得开 */
export function prefetchLazyComponents(): void {
  const load = unfetchedLoaders.shift();
  if (load) {
    // 取不到时不打扰用户，等真正打开时再重试并提示
    requestIdleCallback(() => void load().catch(() => undefined).then(prefetchLazyComponents), { timeout: PREFETCH_DEADLINE_MS });
  }
}

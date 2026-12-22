import type { MessageSummaryDto } from '@volant/shared/contracts';
import { onScopeDispose, ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { useMailboxStore, type DepartureStyle } from '../stores/mailbox-store.ts';
import { useMotion } from './use-motion.ts';

/** 切换视图后各行依次入场，全部到位之前新挂载的行才播放入场动画；之后滚动出来的行直接显示 */
const ENTRANCE_WINDOW_MS = 760;
const ARRIVAL_WINDOW_MS = 1_400;

export interface PlacedMessage {
  message: MessageSummaryDto;
  start: number;
  size: number;
}

/** 已经从数据里移除、还在播放离场动画的行 */
export interface DepartingRow extends PlacedMessage {
  key: string;
  style: DepartureStyle;
  order: number;
}

export interface ListMotion {
  isEntering: Readonly<Ref<boolean>>;
  /** 刚刚收到的邮件，从上方落入 */
  arrivedIds: Readonly<ShallowRef<ReadonlySet<number>>>;
  departingRows: Readonly<ShallowRef<readonly DepartingRow[]>>;
  finishDeparture: (key: string) => void;
}

interface ListMotionOptions {
  /** 视图与筛选条件的标识；变化时整个列表重新入场 */
  viewKey: Readonly<Ref<string>>;
  /** 移除发生的瞬间，各行还在原来的位置 */
  getPlacedMessages: () => PlacedMessage[];
}

/** 列表的入场、来信与离场。只决定哪些行该动，具体的动画写在样式里 */
export function useListMotion({ viewKey, getPlacedMessages }: ListMotionOptions): ListMotion {
  const mailbox = useMailboxStore();
  const { isMotionReduced } = useMotion();

  const isEntering = ref(true);
  const arrivedIds = shallowRef<ReadonlySet<number>>(new Set());
  const departingRows = shallowRef<readonly DepartingRow[]>([]);
  let entranceTimer = 0;
  let arrivalTimer = 0;
  let departureCount = 0;

  watch(
    [viewKey, () => mailbox.messages],
    ([key, messages], [previousKey, previousMessages]) => {
      if (key !== previousKey) {
        isEntering.value = true;
        departingRows.value = [];
      }
      if (isEntering.value) {
        if (messages.length > 0) {
          clearTimeout(entranceTimer);
          entranceTimer = window.setTimeout(() => (isEntering.value = false), ENTRANCE_WINDOW_MS);
        }
        return;
      }
      noteArrivals(messages, previousMessages ?? []);
    },
    { immediate: true },
  );

  /** 比原来最新的一封还新，才是刚收到的；翻页取到的旧邮件与搜索结果不算 */
  function noteArrivals(messages: readonly MessageSummaryDto[], previousMessages: readonly MessageSummaryDto[]): void {
    const newestKnown = previousMessages[0];
    if (!newestKnown || mailbox.isSearching) {
      return;
    }
    const knownIds = new Set(previousMessages.map(({ id }) => id));
    const arrivals = messages.filter(({ id, receivedAt }) => !knownIds.has(id) && receivedAt >= newestKnown.receivedAt);
    if (arrivals.length > 0) {
      arrivedIds.value = new Set(arrivals.map(({ id }) => id));
      clearTimeout(arrivalTimer);
      arrivalTimer = window.setTimeout(() => (arrivedIds.value = new Set()), ARRIVAL_WINDOW_MS);
    }
  }

  // 必须同步执行：等到下一次渲染，这些行的位置就已经不存在了
  watch(
    () => mailbox.departure,
    (departure) => {
      if (!departure || isMotionReduced.value) {
        return;
      }
      departureCount += 1;
      const leavingRows = getPlacedMessages().filter(({ message }) => departure.messageIds.has(message.id));
      departingRows.value = [
        ...departingRows.value,
        ...leavingRows.map((row, order) => ({ ...row, key: `${departureCount}-${row.message.id}`, style: departure.style, order })),
      ];
    },
    { flush: 'sync' },
  );

  function finishDeparture(key: string): void {
    departingRows.value = departingRows.value.filter((row) => row.key !== key);
  }

  onScopeDispose(() => {
    clearTimeout(entranceTimer);
    clearTimeout(arrivalTimer);
  });

  return { isEntering, arrivedIds, departingRows, finishDeparture };
}

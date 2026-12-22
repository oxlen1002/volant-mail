/** 持续产出结果的任务所用的出口：emit 发出一个事件，signal 在界面取消时中止 */
export interface EventOutlet<TEvent> {
  emit: (event: TEvent) => void;
  signal: AbortSignal;
}

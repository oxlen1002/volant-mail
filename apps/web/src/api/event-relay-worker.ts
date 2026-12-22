import { EventRelay } from './event-relay.ts';

/** SharedWorker 的入口：同一浏览器里的所有窗口连到同一个实例，最后一个窗口关闭后随之结束 */
const relay = new EventRelay();

/** DOM 与 WebWorker 两套类型声明不能同时启用，这里只描述用到的部分 */
const workerScope = self as unknown as { onconnect: ((event: MessageEvent) => void) | null };

workerScope.onconnect = ({ ports: [port] }) => {
  if (!port) {
    return;
  }
  const unsubscribe = relay.subscribe((signal) => port.postMessage(signal));
  // 窗口只会发来一种请求，因此不需要区分内容
  port.onmessage = () => relay.reopen();
  port.addEventListener('close', unsubscribe);
};

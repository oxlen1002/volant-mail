import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Component } from 'vue';
import { defineLazyComponent, prefetchLazyComponents } from './lazy-component.ts';

const EMPTY_COMPONENT: Component = { render: () => null };

describe('按需加载的界面', () => {
  let idleTasks: Array<() => void>;

  beforeEach(() => {
    idleTasks = [];
    globalThis.requestIdleCallback = ((task: () => void) => idleTasks.push(task)) as typeof requestIdleCallback;
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'requestIdleCallback');
  });

  /** 执行一次空闲回调，并等它触发的加载结束 */
  async function passIdlePeriod(): Promise<void> {
    idleTasks.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));
  }

  it('定义时不加载；空闲时逐个预取，其中一个失败也不影响后面的', async () => {
    const loadedNames: string[] = [];
    const define = (name: string, isBroken = false): void => {
      defineLazyComponent(async () => {
        loadedNames.push(name);
        if (isBroken) {
          throw new Error('后台已经退出');
        }
        return { default: EMPTY_COMPONENT };
      });
    };
    define('写信窗');
    define('命令面板', true);
    define('附件预览');
    assert.deepEqual(loadedNames, []);

    prefetchLazyComponents();
    assert.equal(idleTasks.length, 1, '一次空闲只取一个');
    await passIdlePeriod();
    assert.deepEqual(loadedNames, ['写信窗']);
    await passIdlePeriod();
    await passIdlePeriod();
    assert.deepEqual(loadedNames, ['写信窗', '命令面板', '附件预览']);
    assert.equal(idleTasks.length, 0);
  });
});

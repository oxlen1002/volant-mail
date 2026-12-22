import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { createCoalescer, createDebouncer } from './schedule.ts';

describe('合并频繁触发', () => {
  let runCount: number;
  const task = (): void => void (runCount += 1);

  beforeEach(() => {
    runCount = 0;
    mock.timers.enable({ apis: ['setTimeout'] });
  });
  afterEach(() => mock.timers.reset());

  it('createCoalescer 在持续触发时仍按节奏执行', () => {
    const { trigger } = createCoalescer(100, task);
    for (let elapsedMs = 0; elapsedMs < 300; elapsedMs += 20) {
      trigger();
      mock.timers.tick(20);
    }
    assert.equal(runCount, 3);
  });

  it('createDebouncer 停下来之后才执行一次', () => {
    const { trigger } = createDebouncer(100, task);
    trigger();
    mock.timers.tick(90);
    trigger();
    mock.timers.tick(90);
    assert.equal(runCount, 0);
    mock.timers.tick(10);
    assert.equal(runCount, 1);
  });

  it('flush 立即执行等待中的任务，没有等待则什么都不做', () => {
    const { trigger, flush } = createDebouncer(100, task);
    flush();
    assert.equal(runCount, 0);
    trigger();
    flush();
    mock.timers.tick(200);
    assert.equal(runCount, 1);
  });

  it('取消后不再执行', () => {
    const coalescer = createCoalescer(100, task);
    const debouncer = createDebouncer(100, task);
    coalescer.trigger();
    debouncer.trigger();
    coalescer.cancel();
    debouncer.cancel();
    mock.timers.tick(200);
    assert.equal(runCount, 0);
  });
});

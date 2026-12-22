import assert from 'node:assert/strict';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { describe, it } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { ResumableStream } from '../../src/utils/resumable-stream.ts';

const CONTENT = Buffer.from('航空信在半路换了一架飞机，信里的字一个也不能少。'.repeat(40));
const MAX_RESUME_COUNT = 2;

/** 按指定大小分块送出内容；设置了 failAt 时送到那里就中断 */
function createSource({ chunkSize, failAt }: { chunkSize: number; failAt?: number }): Readable {
  const deliverable = CONTENT.subarray(0, failAt);
  const chunks = Array.from({ length: Math.ceil(deliverable.length / chunkSize) }, (_, index) => deliverable.subarray(index * chunkSize, (index + 1) * chunkSize));
  return Readable.from(
    (async function* deliver() {
      yield* chunks;
      if (failAt !== undefined) {
        throw new Error('连接断开');
      }
    })(),
    { objectMode: false },
  );
}

function openStream(sources: Array<() => Readable>, isResumable: (failure: Error) => boolean = () => true): { stream: Promise<ResumableStream<Error>>; readonly openCount: number } {
  let openCount = 0;
  const stream = ResumableStream.open({
    openSource: async () => {
      const createNextSource = sources[Math.min(openCount, sources.length - 1)];
      openCount += 1;
      assert.ok(createNextSource);
      return createNextSource();
    },
    toFailure: (error) => (error instanceof Error ? error : new Error(String(error))),
    isResumable,
    maxResumeCount: MAX_RESUME_COUNT,
    resumeDelayMs: 1,
  });
  return {
    stream,
    get openCount() {
      return openCount;
    },
  };
}

describe('断线续传', () => {
  it('没有中断时只打开一次来源', async () => {
    const download = openStream([() => createSource({ chunkSize: 64 })]);
    assert.ok(CONTENT.equals(await buffer(await download.stream)));
    assert.equal(download.openCount, 1);
  });

  it('中断两次、每次分块大小都不同，拼起来仍然逐字节一致', async () => {
    const download = openStream([
      () => createSource({ chunkSize: 64, failAt: 1_000 }),
      () => createSource({ chunkSize: 700, failAt: 1_900 }),
      () => createSource({ chunkSize: 97 }),
    ]);
    assert.ok(CONTENT.equals(await buffer(await download.stream)));
    assert.equal(download.openCount, 3);
  });

  it('续传后还没追上原来的位置就又断开，不会丢掉或重复内容', async () => {
    const download = openStream([
      () => createSource({ chunkSize: 64, failAt: 1_000 }),
      () => createSource({ chunkSize: 64, failAt: 200 }),
      () => createSource({ chunkSize: 64 }),
    ]);
    assert.ok(CONTENT.equals(await buffer(await download.stream)));
  });

  it('次数用完后把错误交给接收方，而不是当成正常结束', async () => {
    const download = openStream([() => createSource({ chunkSize: 64, failAt: 300 })]);
    await assert.rejects(buffer(await download.stream), /连接断开/);
    assert.equal(download.openCount, 1 + MAX_RESUME_COUNT);
  });

  it('不可能恢复的错误不再重试', async () => {
    const download = openStream([() => createSource({ chunkSize: 64, failAt: 300 })], () => false);
    await assert.rejects(buffer(await download.stream), /连接断开/);
    assert.equal(download.openCount, 1);
  });

  it('第一次就打不开时直接抛给调用方', async () => {
    const download = openStream([
      () => {
        throw new Error('登录失败');
      },
    ]);
    await assert.rejects(download.stream, /登录失败/);
    assert.equal(download.openCount, 1);
  });

  it('接收方中途放弃时立刻关掉来源，即使数据还在路上', async () => {
    const stalledSource = new PassThrough();
    stalledSource.write(CONTENT.subarray(0, 10));
    const stream = await openStream([() => stalledSource]).stream;
    stream.once('data', () => stream.destroy());
    await nextTurn();
    await nextTurn();
    assert.equal(stalledSource.destroyed, true);
  });

  it('接收方读得慢时暂停来源，不把整个文件堆进内存', async () => {
    const largeContent = Buffer.alloc(4 * 1024 * 1024);
    let producedBytes = 0;
    const source = new Readable({
      read(size) {
        const content = largeContent.subarray(producedBytes, producedBytes + size);
        producedBytes += content.length;
        this.push(content.length > 0 ? content : null);
      },
    });
    const stream = await openStream([() => source]).stream;
    await nextTurn();
    await nextTurn();
    assert.ok(producedBytes < largeContent.length / 4, `还没有人读取就已经读入 ${producedBytes} 字节`);
    assert.equal((await buffer(stream)).length, largeContent.length);
  });
});

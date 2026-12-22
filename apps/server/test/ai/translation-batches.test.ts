import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTranslationBatches, type NumberedSegment, TranslationReader } from '../../src/ai/translation-batches.ts';
import { TranslationProgress } from '../../src/ai/translation-progress.ts';

function readInChunks(output: string, chunkLength: number, isTruncated = false): NumberedSegment[] {
  const segments: NumberedSegment[] = [];
  const reader = new TranslationReader([0, 1, 2], (segment) => segments.push(segment));
  for (let start = 0; start < output.length; start += chunkLength) {
    reader.push(output.slice(start, start + chunkLength));
  }
  reader.finish({ isTruncated });
  return segments;
}

describe('翻译分批', () => {
  it('第一批较小，顺序不变，单段再长也不会丢', () => {
    const segments = [500, 300, 2000, 5000, 10].map((length, index) => ({ index, text: '字'.repeat(length) }));
    const batches = createTranslationBatches(segments);
    assert.deepEqual(batches.map((batch) => batch.map(({ index }) => index)), [[0], [1, 2], [3], [4]]);
    assert.deepEqual(createTranslationBatches([]), []);
  });
});

describe('译文的流式解析', () => {
  const OUTPUT = '好的，以下是译文：\n[[0]]\n你好\n\n[[1]]\n第一行\n第二行\n[[2]]\n再见';

  it('无论怎样切分都得到同样的结果', () => {
    for (let chunkLength = 1; chunkLength <= OUTPUT.length; chunkLength += 1) {
      assert.deepEqual(readInChunks(OUTPUT, chunkLength), [
        { index: 0, text: '你好' },
        { index: 1, text: '第一行\n第二行' },
        { index: 2, text: '再见' },
      ]);
    }
  });

  it('被截断时舍弃最后一段，忽略重复与多余的编号', () => {
    assert.deepEqual(readInChunks('[[0]]\n你好\n[[1]]\n没写完', 4, true), [{ index: 0, text: '你好' }]);
    assert.deepEqual(readInChunks('[[0]]\n你好\n[[0]]\n重复\n[[9]]\n多余\n[[1]]\n\n[[2]]\n再见', 5), [
      { index: 0, text: '你好' },
      { index: 2, text: '再见' },
    ]);
  });
});

describe('翻译进度', () => {
  it('相同的原文只译一次，译文填到每个位置', () => {
    const translated: Array<[number, string]> = [];
    const progress = new TranslationProgress(['View', 'Hello', 'View'], (index, text) => translated.push([index, text]));
    assert.deepEqual(progress.pendingSegments, [{ index: 0, text: 'View' }, { index: 1, text: 'Hello' }]);
    assert.equal(progress.missingCount, 3);
    progress.complete(progress.getHash(2), '查看');
    assert.deepEqual(translated, [[0, '查看'], [2, '查看']]);
    assert.equal(progress.missingCount, 1);
  });
});

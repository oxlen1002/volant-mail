import { AI_POLICY } from '../config/ai-policy.ts';

export interface NumberedSegment {
  /** 在整封邮件里的序号，译文凭它对应回原来的位置 */
  index: number;
  text: string;
}

/** 按阅读顺序分批；第一批较小，让开头的译文先出现 */
export function createTranslationBatches(segments: readonly NumberedSegment[]): NumberedSegment[][] {
  const { firstBatchLength, batchLength, batchSegments } = AI_POLICY.translation;
  const batches: NumberedSegment[][] = [];
  let currentBatch: NumberedSegment[] = [];
  let currentLength = 0;
  for (const segment of segments) {
    const lengthLimit = batches.length === 0 ? firstBatchLength : batchLength;
    const isFull = currentLength + segment.text.length > lengthLimit || currentBatch.length >= batchSegments;
    if (isFull && currentBatch.length > 0) {
      batches.push(currentBatch);
      currentBatch = [];
      currentLength = 0;
    }
    currentBatch.push(segment);
    currentLength += segment.text.length;
  }
  return currentBatch.length > 0 ? [...batches, currentBatch] : batches;
}

const SEGMENT_MARKER = /\[\[(\d{1,6})\]\]/g;
/** 标记可能被切成两段到达，末尾保留这么多字符等待下一段 */
const MARKER_MAX_LENGTH = 10;

/** 从流式输出里逐段取出译文：看到下一段的标记，就说明上一段已经写完 */
export class TranslationReader {
  readonly #expectedIndexes: Set<number>;
  readonly #onSegment: (segment: NumberedSegment) => void;
  #currentIndex: number | null = null;
  #currentText = '';

  constructor(expectedIndexes: Iterable<number>, onSegment: (segment: NumberedSegment) => void) {
    this.#expectedIndexes = new Set(expectedIndexes);
    this.#onSegment = onSegment;
  }

  push(text: string): void {
    this.#currentText += text;
    let consumedLength = 0;
    for (const marker of this.#currentText.matchAll(SEGMENT_MARKER)) {
      this.#completeSegment(this.#currentText.slice(consumedLength, marker.index));
      this.#currentIndex = Number(marker[1]);
      consumedLength = marker.index + marker[0].length;
    }
    this.#currentText = this.#currentText.slice(consumedLength);
    if (this.#currentIndex === null) {
      // 第一个标记之前的开场白不需要保留
      this.#currentText = this.#currentText.slice(-MARKER_MAX_LENGTH);
    }
  }

  /** 输出被截断时，最后一段大概率不完整，宁可留给下一轮补译 */
  finish({ isTruncated }: { isTruncated: boolean }): void {
    if (!isTruncated) {
      this.#completeSegment(this.#currentText);
    }
  }

  #completeSegment(text: string): void {
    const index = this.#currentIndex;
    const translation = text.trim();
    if (index !== null && translation && this.#expectedIndexes.delete(index)) {
      this.#onSegment({ index, text: translation });
    }
  }
}

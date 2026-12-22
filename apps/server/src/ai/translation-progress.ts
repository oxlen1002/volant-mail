import { createContentHash } from '../utils/content-hash.ts';
import type { NumberedSegment } from './translation-batches.ts';

interface SourceText {
  text: string;
  /** 这段原文在邮件里出现的全部位置 */
  indexes: number[];
}

/** 跟踪整封邮件的翻译进度。相同的原文（例如重复出现的按钮文字）只译一次，译文同时填到每个位置 */
export class TranslationProgress {
  readonly #pendingSources = new Map<string, SourceText>();
  readonly #hashByIndex: string[];
  readonly #onTranslated: (index: number, text: string) => void;

  constructor(segments: readonly string[], onTranslated: (index: number, text: string) => void) {
    this.#onTranslated = onTranslated;
    this.#hashByIndex = segments.map((text) => createContentHash([text]));
    for (const [index, text] of segments.entries()) {
      const sourceHash = this.getHash(index);
      const source = this.#pendingSources.get(sourceHash);
      if (source) {
        source.indexes.push(index);
      } else {
        this.#pendingSources.set(sourceHash, { text, indexes: [index] });
      }
    }
  }

  getHash(index: number): string {
    return this.#hashByIndex[index] ?? '';
  }

  /** 还没有译文的原文，以首次出现的位置编号 */
  get pendingSegments(): NumberedSegment[] {
    return [...this.#pendingSources.values()].map(({ text, indexes }) => ({ index: indexes[0] ?? 0, text }));
  }

  get missingCount(): number {
    return [...this.#pendingSources.values()].reduce((total, { indexes }) => total + indexes.length, 0);
  }

  complete(sourceHash: string, translation: string): void {
    for (const index of this.#pendingSources.get(sourceHash)?.indexes ?? []) {
      this.#onTranslated(index, translation);
    }
    this.#pendingSources.delete(sourceHash);
  }
}

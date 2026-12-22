import type { AiLanguage } from '@volant/shared/ai';
import { LIMITS } from '@volant/shared/limits';
import { needsTranslation } from '../language-detection.ts';
import { SegmentCollector, type CollectedSegment } from './segment-collector.ts';
import { restoreSegment, stripPlaceholders } from './segment-template.ts';

/** translated：只看译文；bilingual：每段原文下面跟着译文 */
export type TranslationView = 'original' | 'translated' | 'bilingual';

/** 从正文里取出、需要翻译的原文，按阅读顺序排列 */
export interface TranslationSources {
  sources: string[];
  /** 篇幅超过上限，有一部分没有取出 */
  isTruncated: boolean;
}

/** 与 mail-html.ts 里正文文档的样式约定 */
const TARGET_CLASS = 'volant-translation';
const OPEN_FOLD_SELECTOR = '.volant-fold[open]';

/** 一段正文的原文与译文。看原文时文档保持原样，不留下任何包裹元素，邮件自带的样式不受影响 */
class SegmentSlot {
  readonly source: string;
  readonly #segment: CollectedSegment;
  readonly #document: Document;
  /** 原文被取下时用它记住位置 */
  readonly #anchor: Comment;
  #target: HTMLElement | null = null;
  #isSourceShown = true;

  constructor(segment: CollectedSegment, frameDocument: Document) {
    this.source = segment.template.text;
    this.#segment = segment;
    this.#document = frameDocument;
    this.#anchor = frameDocument.createComment('');
  }

  get isTranslated(): boolean {
    return this.#target !== null;
  }

  fill(translation: string, language: AiLanguage): void {
    const target = this.#document.createElement('span');
    target.className = TARGET_CLASS;
    target.lang = language;
    target.dir = 'auto';
    target.append(restoreSegment(translation, this.#segment.template, this.#document));
    this.#target = target;
  }

  /** 还没有译文的段落始终显示原文 */
  show(view: TranslationView): HTMLElement | null {
    const target = view === 'original' ? null : this.#target;
    this.#toggleSource(view !== 'translated' || target === null);
    const previousNode = this.#isSourceShown ? this.#segment.nodes.at(-1) : this.#anchor;
    if (!target) {
      this.#target?.remove();
    } else if (previousNode?.nextSibling !== target) {
      previousNode?.after(target);
    }
    return target;
  }

  #toggleSource(isShown: boolean): void {
    if (isShown === this.#isSourceShown) {
      return;
    }
    this.#isSourceShown = isShown;
    const { nodes } = this.#segment;
    if (isShown) {
      this.#anchor.replaceWith(...nodes);
    } else {
      nodes[0].before(this.#anchor);
      nodes.forEach((node) => node.remove());
    }
  }
}

/** 正文文档上的翻译层：取出需要翻译的段落，把译文放回原来的位置，并在几种视图之间切换 */
export class TranslationSurface {
  readonly #document: Document;
  readonly #language: AiLanguage;
  readonly #slots: SegmentSlot[] = [];
  readonly #collectedRoots = new WeakSet<Element>();

  constructor(frameDocument: Document, language: AiLanguage) {
    this.#document = frameDocument;
    this.#language = language;
  }

  /** 取出 root 里的段落。折叠着的往来引用会跳过，等展开时再单独取；取过的地方不会重复取 */
  collect(root: Element = this.#document.body): TranslationSources {
    if (this.#collectedRoots.has(root)) {
      return { sources: [], isTruncated: false };
    }
    for (const element of [root, ...root.querySelectorAll(OPEN_FOLD_SELECTOR)]) {
      this.#collectedRoots.add(element);
    }
    const segments = new SegmentCollector(this.#document)
      .collect(root)
      .filter(({ template }) => needsTranslation(stripPlaceholders(template.text), this.#language));
    let remainingLength = LIMITS.translationTotalLength;
    const affordableSegments = segments.slice(0, LIMITS.translationSegments).filter(({ template: { text } }) => {
      const isAffordable = text.length <= Math.min(remainingLength, LIMITS.translationSegmentLength);
      remainingLength -= isAffordable ? text.length : 0;
      return isAffordable;
    });
    const slots = affordableSegments.map((segment) => new SegmentSlot(segment, this.#document));
    this.#slots.push(...slots);
    return { sources: slots.map(({ source }) => source), isTruncated: slots.length < segments.length };
  }

  /** 按视图更新全部段落，返回这一次新出现的译文，供调用方播放动画 */
  render(translations: ReadonlyMap<string, string>, view: TranslationView): HTMLElement[] {
    this.#document.documentElement.dataset.translation = view;
    const revealedTargets: HTMLElement[] = [];
    for (const slot of this.#slots) {
      const translation = slot.isTranslated ? undefined : translations.get(slot.source);
      if (translation !== undefined) {
        slot.fill(translation, this.#language);
      }
      const target = slot.show(view);
      if (target && translation !== undefined) {
        revealedTargets.push(target);
      }
    }
    return revealedTargets;
  }
}

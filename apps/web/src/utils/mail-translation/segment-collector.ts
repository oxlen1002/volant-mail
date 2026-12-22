import { isAtomic, isBlankText, isElement, isLineBreak, isText } from './dom-nodes.ts';
import { encodeSegment, type SegmentTemplate } from './segment-template.ts';

/** 正文里一段连续的文字：相邻的行内内容，直到遇见块级元素或空行 */
export interface CollectedSegment {
  /** 彼此相邻的兄弟节点，译文就放在它们的位置上 */
  nodes: [ChildNode, ...ChildNode[]];
  template: SegmentTemplate;
}

/** 折叠起来的往来引用等用户展开后再译；代码保持原样 */
const SKIPPED_SELECTOR = 'style, script, title, code, .volant-fold > summary, .volant-fold:not([open])';
/** 括号让 split 保留空行本身 */
const BLANK_LINES = /(\n[^\S\n]*(?:\n[^\S\n]*)+)/;

function isEdgeSpace(node: Node): boolean {
  return isBlankText(node) || isLineBreak(node) || node.nodeType === Node.COMMENT_NODE;
}

/** 首尾的空白与换行留在原处，不随译文替换，段落间距才不会变化 */
function trimEdges(nodes: ChildNode[]): ChildNode[] {
  const start = nodes.findIndex((node) => !isEdgeSpace(node));
  const end = nodes.findLastIndex((node) => !isEdgeSpace(node));
  return start < 0 ? [] : nodes.slice(start, end + 1);
}

/** 在空行与首尾空白处把文字节点切开：显示效果不变，但每一段都能单独替换 */
function splitPlainText(text: Text): Text[] {
  const content = text.data.trim();
  const start = text.data.indexOf(content);
  const pieces = [text.data.slice(0, start), ...content.split(BLANK_LINES), text.data.slice(start + content.length)].filter(Boolean);
  let remainder = text;
  return pieces.map(({ length }, index) => {
    const piece = remainder;
    if (index < pieces.length - 1) {
      remainder = piece.splitText(length);
    }
    return piece;
  });
}

function hasDoubleLineBreak(element: Element): boolean {
  return [...element.querySelectorAll('br')].some((lineBreak) => {
    let next = lineBreak.nextSibling;
    while (next && isBlankText(next)) {
      next = next.nextSibling;
    }
    return next !== null && isLineBreak(next);
  });
}

export class SegmentCollector {
  readonly #view: Window;
  readonly #segments: CollectedSegment[] = [];
  readonly #inlineCache = new WeakMap<Element, boolean>();

  constructor(frameDocument: Document) {
    const { defaultView } = frameDocument;
    if (!defaultView) {
      throw new Error('正文文档还没有显示，无法判断排版');
    }
    this.#view = defaultView;
  }

  /** 按阅读顺序返回 root 里的全部段落 */
  collect(root: Element): CollectedSegment[] {
    this.#visit(root);
    return this.#segments;
  }

  #visit(container: Element): void {
    const keepsLineBreaks = this.#view.getComputedStyle(container).whiteSpace.startsWith('pre');
    const children = [...container.childNodes].flatMap((node) => (keepsLineBreaks && isText(node) ? splitPlainText(node) : [node]));
    let run: ChildNode[] = [];
    const finishRun = (): void => {
      this.#addRun(trimEdges(run), keepsLineBreaks);
      run = [];
    };
    for (const child of children) {
      if (this.#isParagraphBreak(child, run, keepsLineBreaks)) {
        finishRun();
      } else if (!isElement(child) || this.#isInline(child)) {
        run.push(child);
      } else {
        finishRun();
        this.#visitUnlessSkipped(child);
      }
    }
    finishRun();
  }

  #visitUnlessSkipped(element: Element): void {
    const { display, visibility } = this.#view.getComputedStyle(element);
    const isCodeBlock = element.tagName === 'PRE' && element.querySelector('code') !== null;
    if (display !== 'none' && visibility !== 'hidden' && !isCodeBlock && !element.matches(SKIPPED_SELECTOR)) {
      this.#visit(element);
    }
  }

  #addRun(nodes: ChildNode[], keepsLineBreaks: boolean): void {
    const [firstNode, ...otherNodes] = nodes;
    if (!firstNode) {
      return;
    }
    if (otherNodes.length > 0 || !isElement(firstNode)) {
      const template = encodeSegment(nodes, { keepsLineBreaks, isPlainWrapper: (element) => this.#isPlainWrapper(element) });
      this.#segments.push({ nodes: [firstNode, ...otherNodes], template });
    } else if (!isAtomic(firstNode)) {
      // 整段都包在同一个元素里时直接深入进去，译文自然沿用它的样式，不需要写标签
      this.#visitUnlessSkipped(firstNode);
    }
  }

  /** 连续两个换行，或纯文本里的空行 */
  #isParagraphBreak(node: ChildNode, run: readonly ChildNode[], keepsLineBreaks: boolean): boolean {
    if (keepsLineBreaks && isText(node)) {
      return isBlankText(node) && node.data.split('\n').length > 2;
    }
    const previousNode = run.findLast((candidate) => !isBlankText(candidate) && candidate.nodeType !== Node.COMMENT_NODE);
    return isLineBreak(node) && previousNode !== undefined && isLineBreak(previousNode);
  }

  /** 是否可以作为一句话的一部分：自身与里面的内容都是行内排版，并且没有分段 */
  #isInline(element: Element): boolean {
    const cachedResult = this.#inlineCache.get(element);
    if (cachedResult !== undefined) {
      return cachedResult;
    }
    const isInline = isLineBreak(element) || this.#checkInline(element);
    this.#inlineCache.set(element, isInline);
    return isInline;
  }

  #checkInline(element: Element): boolean {
    const { display, whiteSpace } = this.#view.getComputedStyle(element);
    if (!/^(?:inline|contents|ruby)/.test(display)) {
      return false;
    }
    const hasBlankLine = whiteSpace.startsWith('pre') && BLANK_LINES.test(element.textContent ?? '');
    return !hasBlankLine && !hasDoubleLineBreak(element) && [...element.children].every((child) => this.#isInline(child));
  }

  /** 字体等细节不同不影响理解；颜色、粗细、字号与底色才是作者有意为之的强调 */
  #isPlainWrapper(element: HTMLElement): boolean {
    if (!/^(?:SPAN|FONT)$/.test(element.tagName) || !element.parentElement) {
      return false;
    }
    const style = this.#view.getComputedStyle(element);
    const parentStyle = this.#view.getComputedStyle(element.parentElement);
    const isUndecorated = /^(?:none|)$/.test(style.textDecorationLine) && /^(?:transparent|rgba\(0, 0, 0, 0\)|)$/.test(style.backgroundColor);
    return (
      isUndecorated &&
      style.display === 'inline' &&
      style.color === parentStyle.color &&
      style.fontWeight === parentStyle.fontWeight &&
      style.fontStyle === parentStyle.fontStyle &&
      style.fontSize === parentStyle.fontSize
    );
  }
}

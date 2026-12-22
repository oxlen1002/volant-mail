import { isAtomic, isBlankText, isElement, isLineBreak, isText } from './dom-nodes.ts';

/**
 * 段落与文字之间的相互转换。
 * 加粗、链接、图片等行内元素写成编号标签 <x1>…</x1>、<x2/> 交给模型，译文里的标签再换回原来的元素。
 * 译文只会以文字节点的形式写入，标签只能对应到已经净化过的元素，模型的输出无法带入新的标记。
 */
interface InlineWrapper {
  /** 层层相套、之间没有其他内容的元素合并为一个标签，由外到内排列，至少有一个 */
  elements: [HTMLElement, ...HTMLElement[]];
  isAtomic: boolean;
}

export interface SegmentTemplate {
  text: string;
  wrappers: InlineWrapper[];
  /** 换行符本身就能显示为换行（纯文本正文），不需要改写成 <br> */
  keepsLineBreaks: boolean;
}

interface EncodeOptions {
  keepsLineBreaks: boolean;
  /** 与周围文字看起来没有区别的元素不写标签，减少对模型的干扰 */
  isPlainWrapper: (element: HTMLElement) => boolean;
}

/** 旧式邮件把每行折到 70 多个字符，这种换行不是作者的本意，翻译前要接回一整段 */
const HARD_WRAPPED_LINE = { minLength: 50, maxLength: 90 } as const;
const PLACEHOLDER = /<(\/?)x(\d{1,4})\s*(\/?)>/gi;

function joinHardWrappedLines(text: string): string {
  const lines = text.split('\n');
  const isHardWrapped = lines.length > 1 && lines.slice(0, -1).every(({ length }) => length >= HARD_WRAPPED_LINE.minLength && length <= HARD_WRAPPED_LINE.maxLength);
  return isHardWrapped ? lines.join(' ') : text;
}

/** 元素里除了另一个元素之外没有别的内容时，一直深入到最里层 */
function collectNestedElements(element: HTMLElement): InlineWrapper['elements'] {
  const elements: InlineWrapper['elements'] = [element];
  for (let current = element; ; ) {
    const [onlyChild, ...otherChildren] = [...current.childNodes].filter((node) => !isBlankText(node));
    if (!onlyChild || otherChildren.length > 0 || !isElement(onlyChild) || isAtomic(onlyChild) || isLineBreak(onlyChild)) {
      return elements;
    }
    elements.push(onlyChild);
    current = onlyChild;
  }
}

class SegmentEncoder {
  readonly #wrappers: InlineWrapper[] = [];
  readonly #options: EncodeOptions;
  #text = '';

  constructor(options: EncodeOptions) {
    this.#options = options;
  }

  encode(nodes: Iterable<Node>): this {
    for (const node of nodes) {
      if (isText(node)) {
        this.#text += this.#options.keepsLineBreaks ? node.data : node.data.replace(/\s+/g, ' ');
      } else if (isLineBreak(node)) {
        this.#text += '\n';
      } else if (isElement(node)) {
        this.#encodeElement(node);
      }
    }
    return this;
  }

  finish(): SegmentTemplate {
    const { keepsLineBreaks } = this.#options;
    const text = this.#text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
    return { text: keepsLineBreaks ? joinHardWrappedLines(text) : text, wrappers: this.#wrappers, keepsLineBreaks };
  }

  #encodeElement(element: HTMLElement): void {
    if (isAtomic(element)) {
      this.#text += `<x${this.#addWrapper({ elements: [element], isAtomic: true })}/>`;
      return;
    }
    const isEmpty = !element.textContent?.trim() && !element.querySelector('img');
    if (isEmpty || this.#options.isPlainWrapper(element)) {
      this.encode(element.childNodes);
      return;
    }
    const elements = collectNestedElements(element);
    const number = this.#addWrapper({ elements, isAtomic: false });
    this.#text += `<x${number}>`;
    this.encode((elements.at(-1) ?? element).childNodes);
    this.#text += `</x${number}>`;
  }

  /** 编号从 1 开始 */
  #addWrapper(wrapper: InlineWrapper): number {
    return this.#wrappers.push(wrapper);
  }
}

export function encodeSegment(nodes: Iterable<Node>, options: EncodeOptions): SegmentTemplate {
  return new SegmentEncoder(options).encode(nodes).finish();
}

/** 去掉占位标签，只留文字，用来判断语言 */
export function stripPlaceholders(text: string): string {
  return text.replace(PLACEHOLDER, ' ');
}

// ---------- 还原 ----------

/** 按译文重建段落。模型漏掉、重复或写错标签时尽量保住内容：文字照常显示，丢失的链接与图片补回来 */
class SegmentDecoder {
  readonly #template: SegmentTemplate;
  readonly #document: Document;
  readonly #fragment: DocumentFragment;
  readonly #openNumbers: number[] = [];
  /** 每个标签在译文里对应的最里层元素 */
  readonly #containers = new Map<number, Node>();

  constructor(template: SegmentTemplate, frameDocument: Document) {
    this.#template = template;
    this.#document = frameDocument;
    this.#fragment = frameDocument.createDocumentFragment();
  }

  decode(translation: string): DocumentFragment {
    let consumedLength = 0;
    for (const match of translation.matchAll(PLACEHOLDER)) {
      const [placeholder, closingSlash, rawNumber, selfClosingSlash] = match;
      const number = Number(rawNumber);
      this.#appendText(translation.slice(consumedLength, match.index));
      consumedLength = match.index + placeholder.length;
      if (closingSlash) {
        this.#close(number);
      } else {
        this.#open(number, Boolean(selfClosingSlash));
      }
    }
    this.#appendText(translation.slice(consumedLength));
    this.#restoreLostElements();
    return this.#fragment;
  }

  get #container(): Node {
    return this.#containers.get(this.#openNumbers.at(-1) ?? 0) ?? this.#fragment;
  }

  #appendText(text: string): void {
    if (this.#template.keepsLineBreaks) {
      this.#container.appendChild(this.#document.createTextNode(text));
      return;
    }
    for (const [index, line] of text.split('\n').entries()) {
      if (index > 0) {
        this.#container.appendChild(this.#document.createElement('br'));
      }
      if (line) {
        this.#container.appendChild(this.#document.createTextNode(line));
      }
    }
  }

  #open(number: number, isSelfClosing: boolean): void {
    const wrapper = this.#template.wrappers[number - 1];
    if (!wrapper || this.#containers.has(number)) {
      return;
    }
    const innermost = wrapper.elements.reduce<Node>((parent, element) => parent.appendChild(element.cloneNode(false)), this.#container);
    this.#containers.set(number, innermost);
    if (!wrapper.isAtomic && !isSelfClosing) {
      this.#openNumbers.push(number);
    }
  }

  /** 只关闭确实打开过的标签；夹在里面没有关好的，一并关上 */
  #close(number: number): void {
    const index = this.#openNumbers.lastIndexOf(number);
    if (index >= 0) {
      this.#openNumbers.length = index;
    }
  }

  #restoreLostElements(): void {
    for (const [index, { elements, isAtomic: isAtomicWrapper }] of this.#template.wrappers.entries()) {
      const container = this.#containers.get(index + 1);
      if (!container) {
        const isSignificant = elements.some((element) => element.matches('a[href], img'));
        this.#fragment.append(...(isSignificant ? [' ', elements[0].cloneNode(true)] : []));
      } else if (!isAtomicWrapper && !container.hasChildNodes()) {
        // 标签还在，里面的文字却漏了，用原文补上，避免留下点不到的空链接
        const originalNodes = elements.at(-1)?.childNodes ?? [];
        originalNodes.forEach((node) => container.appendChild(node.cloneNode(true)));
      }
    }
  }
}

export function restoreSegment(translation: string, template: SegmentTemplate, frameDocument: Document): DocumentFragment {
  return new SegmentDecoder(template, frameDocument).decode(translation);
}

const OPENING_TAG = '<think>';
const CLOSING_TAG = '</think>';

type FilterStage = 'detecting' | 'thinking' | 'answering';

/** 部分本机模型把思考过程写在正文开头的 <think> 标签里，不应显示给用户 */
export class ThinkingFilter {
  readonly #onText: (text: string) => void;
  #stage: FilterStage = 'detecting';
  #pendingText = '';

  constructor(onText: (text: string) => void) {
    this.#onText = onText;
  }

  push(text: string): void {
    if (this.#stage === 'answering') {
      this.#onText(text);
      return;
    }
    this.#pendingText += text;
    if (this.#stage === 'detecting') {
      this.#detectOpening();
    }
    if (this.#stage === 'thinking') {
      this.#skipThinking();
    }
  }

  /** 全文结束时调用；内容过短、始终没能判断出是不是标签的部分在这里补发 */
  finish(): void {
    if (this.#stage === 'detecting' && this.#pendingText) {
      this.#answer(this.#pendingText);
    }
  }

  #detectOpening(): void {
    const leadingText = this.#pendingText.trimStart();
    if (leadingText.startsWith(OPENING_TAG)) {
      this.#stage = 'thinking';
    } else if (!OPENING_TAG.startsWith(leadingText)) {
      this.#answer(this.#pendingText);
    }
  }

  #skipThinking(): void {
    const closingIndex = this.#pendingText.indexOf(CLOSING_TAG);
    if (closingIndex >= 0) {
      this.#answer(this.#pendingText.slice(closingIndex + CLOSING_TAG.length).trimStart());
    } else {
      // 结束标签可能被切成两段到达，保留末尾用来拼接
      this.#pendingText = this.#pendingText.slice(-CLOSING_TAG.length);
    }
  }

  #answer(text: string): void {
    this.#stage = 'answering';
    this.#pendingText = '';
    if (text) {
      this.#onText(text);
    }
  }
}

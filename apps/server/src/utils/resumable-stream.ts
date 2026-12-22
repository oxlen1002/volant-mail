import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

interface ResumableStreamOptions<TFailure extends Error> {
  /** 从头打开来源；每次续传都会重新调用，因此每次的内容必须相同 */
  openSource: () => Promise<Readable>;
  /** 把来源抛出的错误转换成交给接收方的错误 */
  toFailure: (error: unknown) => TFailure;
  /** 这次中断换一条连接是否可能恢复 */
  isResumable: (failure: TFailure) => boolean;
  maxResumeCount: number;
  /** 每次续传前的等待，逐次加长 */
  resumeDelayMs: number;
}

/** 来源中断后重新打开，跳过已经送出的字节接着传，接收方感觉不到中断 */
export class ResumableStream<TFailure extends Error> extends Readable {
  readonly #options: ResumableStreamOptions<TFailure>;
  #source: Readable;
  #deliveredBytes = 0;
  /** 当前来源里还有多少字节是之前送出过的 */
  #bytesToSkip = 0;
  #resumeCount = 0;

  /** 第一次就打不开时直接抛给调用方，此时还没有开始传输 */
  static async open<TFailure extends Error>(options: ResumableStreamOptions<TFailure>): Promise<ResumableStream<TFailure>> {
    try {
      return new ResumableStream(await options.openSource(), options);
    } catch (error) {
      throw options.toFailure(error);
    }
  }

  private constructor(source: Readable, options: ResumableStreamOptions<TFailure>) {
    super();
    this.#options = options;
    this.#source = source;
    this.#follow(source);
  }

  override _read(): void {
    this.#source.resume();
  }

  /** 接收方中途放弃时立刻关掉来源，不等正在路上的数据 */
  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.#source.destroy();
    callback(error);
  }

  #follow(source: Readable): void {
    this.#source = source;
    this.#bytesToSkip = this.#deliveredBytes;
    source.on('data', (content: Buffer) => this.#forward(content));
    source.once('end', () => this.push(null));
    source.once('error', (error) => void this.#resume(error));
  }

  #forward(content: Buffer): void {
    const newContent = content.subarray(this.#bytesToSkip);
    this.#bytesToSkip -= content.length - newContent.length;
    this.#deliveredBytes += newContent.length;
    if (newContent.length > 0 && !this.push(newContent)) {
      this.#source.pause();
    }
  }

  async #resume(error: unknown): Promise<void> {
    const failure = this.#options.toFailure(error);
    if (this.#resumeCount >= this.#options.maxResumeCount || !this.#options.isResumable(failure)) {
      this.destroy(failure);
      return;
    }
    this.#resumeCount += 1;
    await delay(this.#options.resumeDelayMs * this.#resumeCount);
    if (this.destroyed) {
      return;
    }
    try {
      const source = await this.#options.openSource();
      if (this.destroyed) {
        source.destroy();
        return;
      }
      this.#follow(source);
    } catch (reopenError) {
      await this.#resume(reopenError);
    }
  }
}

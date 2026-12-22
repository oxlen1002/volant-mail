import { once } from 'node:events';
import type { Socket } from 'node:net';
import { connect as connectTls } from 'node:tls';

/** IMAP 与 SMTP 都是逐行收发的文本协议；连接可以中途升级为 TLS，会话对象保持不变 */
export class LineSession {
  #socket: Socket;
  #received = '';
  readonly #signal: AbortSignal;

  constructor(socket: Socket, signal: AbortSignal) {
    this.#socket = socket;
    this.#signal = signal;
  }

  /** 按系统信任的根证书校验对方身份，证书与主机名不符时抛错 */
  async upgradeToTls(host: string): Promise<void> {
    const secureSocket = connectTls({ socket: this.#socket, servername: host });
    await once(secureSocket, 'secureConnect', { signal: this.#signal });
    this.#socket = secureSocket;
  }

  async readLine(): Promise<string> {
    let lineEnd = this.#received.indexOf('\n');
    while (lineEnd < 0) {
      this.#received += await this.#receive();
      lineEnd = this.#received.indexOf('\n');
    }
    const line = this.#received.slice(0, lineEnd).replace(/\r$/, '');
    this.#received = this.#received.slice(lineEnd + 1);
    return line;
  }

  /** 一直读到满足条件的那一行为止，返回途中的全部内容 */
  async readUntil(isLastLine: (line: string) => boolean): Promise<string[]> {
    const lines: string[] = [];
    do {
      lines.push(await this.readLine());
    } while (!isLastLine(lines.at(-1) ?? ''));
    return lines;
  }

  writeLine(line: string): void {
    this.#socket.write(`${line}\r\n`);
  }

  close(): void {
    this.#socket.destroy();
  }

  /** 两次读取之间保持暂停，避免没有监听者时丢失数据 */
  async #receive(): Promise<string> {
    const closing = new AbortController();
    try {
      const nextChunk = once(this.#socket, 'data', { signal: this.#signal }) as Promise<[Buffer]>;
      const closed = once(this.#socket, 'close', { signal: closing.signal }).then(() => {
        throw new Error('服务器主动断开了连接');
      });
      // 先收到数据时，等待断开的那一支会被取消，不应当作未处理的异常
      closed.catch(() => undefined);
      nextChunk.catch(() => undefined);
      this.#socket.resume();
      const [chunk] = await Promise.race([nextChunk, closed]);
      this.#socket.pause();
      return chunk.toString('latin1');
    } finally {
      closing.abort();
    }
  }
}

import { EventEmitter, once } from 'node:events';
import { createInterface } from 'node:readline';
import { PassThrough, type Readable, type Writable } from 'node:stream';
import { DesktopHost, type HostInstruction, type HostReport } from '../../src/desktop/desktop-host.ts';

type InstructionOfType<TType extends HostInstruction['type']> = Extract<HostInstruction, { type: TType }>;

const WAIT_TIMEOUT_MS = 15_000;

/** 代替打包后的桌面程序：记下收到的指令并照常答复，但不会真的打开窗口 */
export class HostStandIn {
  readonly instructions: HostInstruction[] = [];
  /** 设为 false 时窗口迟迟不出现，由测试决定何时报告 */
  showsWindowsPromptly = true;
  readonly #reportStream: Writable;
  readonly #arrivals = new EventEmitter();

  constructor(reportStream: Writable, instructionStream: Readable) {
    this.#reportStream = reportStream;
    createInterface({ input: instructionStream }).on('line', (line) => this.#receive(JSON.parse(line) as HostInstruction));
  }

  report(report: HostReport): void {
    this.#reportStream.write(`${JSON.stringify(report)}\n`);
  }

  /** 桌面程序被结束 */
  leave(): void {
    this.#reportStream.end();
  }

  list<TType extends HostInstruction['type']>(type: TType): Array<InstructionOfType<TType>> {
    return this.instructions.filter((instruction): instruction is InstructionOfType<TType> => instruction.type === type);
  }

  /** 已经收到过的同样算数 */
  async waitFor<TType extends HostInstruction['type']>(
    type: TType,
    matches: (instruction: InstructionOfType<TType>) => boolean = () => true,
  ): Promise<InstructionOfType<TType>> {
    const signal = AbortSignal.timeout(WAIT_TIMEOUT_MS);
    for (;;) {
      const received = this.list(type).find(matches);
      if (received) {
        return received;
      }
      await once(this.#arrivals, 'instruction', { signal }).catch(() => {
        throw new Error(`没有等到指令 ${type}，已收到：\n${this.instructions.map((instruction) => JSON.stringify(instruction)).join('\n')}`);
      });
    }
  }

  #receive(instruction: HostInstruction): void {
    this.instructions.push(instruction);
    if (instruction.type === 'show-window' || instruction.type === 'watch-window') {
      if (this.showsWindowsPromptly) {
        this.report({ type: 'window-shown', isShown: true });
      }
    } else if (instruction.type === 'close-windows') {
      this.report({ type: 'windows-closed' });
    }
    this.#arrivals.emit('instruction');
  }
}

/** 服务与测试在同一进程里时，用内存中的流把两端接起来 */
export function connectHostStandIn(): { host: DesktopHost; standIn: HostStandIn } {
  const reportStream = new PassThrough();
  const instructionStream = new PassThrough();
  return { host: new DesktopHost(reportStream, instructionStream), standIn: new HostStandIn(reportStream, instructionStream) };
}

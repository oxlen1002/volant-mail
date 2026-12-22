import type { ServerResponse } from 'node:http';

export type FinishReason = 'stop' | 'length' | 'content_filter';

/** 两种协议各自的流式写法；chunks 逐段写出，之后写明结束原因 */
export interface StreamWriter {
  begin: (response: ServerResponse, model: string) => void;
  writeText: (response: ServerResponse, text: string) => void;
  finish: (response: ServerResponse, reason: FinishReason) => void;
}

function writeData(response: ServerResponse, payload: unknown): void {
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function writeNamedEvent(response: ServerResponse, payload: { type: string } & Record<string, unknown>): void {
  response.write(`event: ${payload.type}\ndata: ${JSON.stringify(payload)}\n\n`);
}

function beginEventStream(response: ServerResponse): void {
  response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
}

export const OPENAI_STREAM_WRITER: StreamWriter = {
  begin: (response) => {
    beginEventStream(response);
    writeData(response, { choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }] });
  },
  writeText: (response, text) => writeData(response, { choices: [{ index: 0, delta: { content: text }, finish_reason: null }] }),
  finish: (response, reason) => {
    writeData(response, { choices: [{ index: 0, delta: {}, finish_reason: reason }] });
    response.end('data: [DONE]\n\n');
  },
};

const ANTHROPIC_STOP_REASONS: Record<FinishReason, string> = { stop: 'end_turn', length: 'max_tokens', content_filter: 'refusal' };

export const ANTHROPIC_STREAM_WRITER: StreamWriter = {
  begin: (response, model) => {
    beginEventStream(response);
    writeNamedEvent(response, {
      type: 'message_start',
      message: {
        id: 'msg_sandbox',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    });
    writeNamedEvent(response, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  },
  writeText: (response, text) =>
    writeNamedEvent(response, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
  finish: (response, reason) => {
    writeNamedEvent(response, { type: 'content_block_stop', index: 0 });
    writeNamedEvent(response, {
      type: 'message_delta',
      delta: { stop_reason: ANTHROPIC_STOP_REASONS[reason], stop_sequence: null },
      usage: { output_tokens: 1 },
    });
    writeNamedEvent(response, { type: 'message_stop' });
    response.end();
  },
};

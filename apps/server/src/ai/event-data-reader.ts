const DATA_PREFIX = 'data:';
const LINE_BREAK = /\r\n|\r|\n/;

/** 逐条读出 SSE 响应里的 data 内容；注释行与心跳直接跳过 */
export async function* readEventData(body: ReadableStream<Uint8Array>, onActivity: () => void): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let unfinishedLine = '';
  for await (const bytes of body) {
    onActivity();
    const lines = (unfinishedLine + decoder.decode(bytes, { stream: true })).split(LINE_BREAK);
    unfinishedLine = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith(DATA_PREFIX)) {
        yield line.slice(DATA_PREFIX.length).trim();
      }
    }
  }
  if (unfinishedLine.startsWith(DATA_PREFIX)) {
    yield unfinishedLine.slice(DATA_PREFIX.length).trim();
  }
}

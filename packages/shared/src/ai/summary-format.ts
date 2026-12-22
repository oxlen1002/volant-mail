/**
 * 总结的文本格式：每行以一个标记开头，模型写出一行，界面就能显示一行。
 * 选用行标记而不是 JSON，是因为 JSON 在写完之前无法可靠解析，也更容易因漏一个引号而整体作废。
 */
export const SUMMARY_MARKERS = {
  headline: '#',
  warning: '!',
  point: '-',
  task: '>',
} as const;

export type SummaryPart = keyof typeof SUMMARY_MARKERS;
type SummaryMarker = (typeof SUMMARY_MARKERS)[SummaryPart];

export interface SummaryTask {
  text: string;
  /** 截止时间；邮件没有提到时为空 */
  due: string;
}

export interface SummaryContent {
  headline: string;
  points: string[];
  tasks: SummaryTask[];
  warning: string;
  /** 最后写下的那一行属于哪一部分；逐字显示时光标停在那里 */
  lastPart: SummaryPart | null;
}

const MARKED_LINE = /^([#>!-])[#>!-]*\s*(.*)$/;
/** 模型有时会换用别的列表符号，一律视为要点 */
const ALTERNATIVE_BULLET = /^(?:[•·]|\*(?=\s)|\d{1,2}[.)、](?!\d))\s*(.*)$/;
const CODE_FENCE = /^```/;
/** 界面按纯文字显示，顺手写出的 Markdown 强调需要去掉 */
const EMPHASIS = /(\*\*|__|`)(.+?)\1/g;
const DUE_SEPARATOR = /\s*[|｜]\s*/;

function readLine(rawLine: string): { marker: SummaryMarker | null; content: string } {
  const line = rawLine.trim();
  if (CODE_FENCE.test(line)) {
    return { marker: null, content: '' };
  }
  const [, marker, markedContent] = MARKED_LINE.exec(line) ?? [];
  const [, bulletContent] = ALTERNATIVE_BULLET.exec(line) ?? [];
  return {
    marker: bulletContent === undefined ? ((marker as SummaryMarker | undefined) ?? null) : SUMMARY_MARKERS.point,
    content: (markedContent ?? bulletContent ?? line).replace(EMPHASIS, '$2').trim(),
  };
}

function parseTask(content: string): SummaryTask {
  const [text = '', due = ''] = content.split(DUE_SEPARATOR);
  return { text, due };
}

/** 没有标记的行按上下文归类：第一行是概括，其余是要点 */
function choosePart(marker: SummaryMarker | null, hasHeadline: boolean): SummaryPart {
  if (marker === SUMMARY_MARKERS.task) {
    return 'task';
  }
  if (marker === SUMMARY_MARKERS.warning) {
    return 'warning';
  }
  return marker === SUMMARY_MARKERS.point || hasHeadline ? 'point' : 'headline';
}

/** 可以对写到一半的文本反复调用；格式有偏差时尽量归类，不丢弃内容 */
export function parseSummary(text: string): SummaryContent {
  const summary: SummaryContent = { headline: '', points: [], tasks: [], warning: '', lastPart: null };
  for (const line of text.split('\n')) {
    const { marker, content } = readLine(line);
    if (!content) {
      continue;
    }
    const part = choosePart(marker, summary.headline !== '');
    summary.lastPart = part;
    if (part === 'task') {
      summary.tasks.push(parseTask(content));
    } else if (part === 'point') {
      summary.points.push(content);
    } else {
      summary[part] ||= content;
    }
  }
  return summary;
}

/** 复制到剪贴板时使用的纯文字版本 */
export function formatSummaryAsText({ headline, points, tasks, warning }: SummaryContent): string {
  return [
    headline,
    warning && `⚠ ${warning}`,
    ...points.map((point) => `• ${point}`),
    ...tasks.map(({ text, due }) => `□ ${text}${due ? `（${due}）` : ''}`),
  ]
    .filter(Boolean)
    .join('\n');
}

import { startAiSandbox, type AiSandbox, type AiSandboxRequest } from '@volant/ai-sandbox';
import { AI_LANGUAGE_NAMES } from '@volant/shared/ai';
import { createSampleSummaries, SAMPLE_TRANSLATIONS } from './sample-ai-answers.ts';

/** 只在本机沙盒里有效，不对应任何真实服务 */
export const DEMO_AI_KEY = 'offline-demo-key';
export const DEMO_AI_MODEL = '演示用模拟模型';

/** 接近真实服务的速度，便于看清逐字写出与逐段译出的过程 */
const THINKING_DELAY_MS = 1_100;
const CHUNK_DELAY_MS = 38;

const SUMMARY_PROMPT_OPENING = 'You summarize email';
const TRANSLATION_PROMPT_OPENING = 'You are a professional translator';
const REPLY_PREFIX = /^(?:(?:re|fwd?|回复|转发)\s*[:：]\s*)+/i;
const NUMBERED_SEGMENT = /\[\[(\d+)\]\]\n([\s\S]*?)(?=\n\n\[\[\d+\]\]\n|$)/g;
const EXCERPT_LINES = 3;

function summarizeSample({ prompt }: AiSandboxRequest): string {
  const newestMail = prompt.slice(prompt.lastIndexOf('<mail>'));
  const subject = (/^Subject: (.*)$/m.exec(newestMail)?.[1] ?? '').replace(REPLY_PREFIX, '');
  const summary = createSampleSummaries().find(({ subjectPrefix }) => subject.startsWith(subjectPrefix));
  if (summary) {
    return summary.lines.join('\n');
  }
  const bodyLines = newestMail
    .slice(newestMail.indexOf('\n\n'))
    .replace('</mail>', '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return [`# ${subject}`, ...bodyLines.slice(0, EXCERPT_LINES).map((line) => `- ${line}`), '- （离线体验没有为这封信准备总结，以上摘自原文）'].join('\n');
}

function translateSample({ system, prompt }: AiSandboxRequest): string {
  const isPrepared = system.includes(AI_LANGUAGE_NAMES['zh-Hans'].promptName);
  return [...prompt.matchAll(NUMBERED_SEGMENT)]
    .map(([, index, source = '']) => `[[${index}]]\n${(isPrepared && SAMPLE_TRANSLATIONS.get(source.trim())) || `〔模拟译文〕${source}`}`)
    .join('\n\n');
}

function answerRequest(request: AiSandboxRequest): string {
  if (request.system.startsWith(SUMMARY_PROMPT_OPENING)) {
    return summarizeSample(request);
  }
  if (request.system.startsWith(TRANSLATION_PROMPT_OPENING)) {
    return translateSample(request);
  }
  return 'OK';
}

/** 离线体验用的模拟 AI：回答都是预先写好的，不调用真实模型，也不连接外部网络 */
export function startDemoAi(): Promise<AiSandbox> {
  return startAiSandbox({
    apiKey: DEMO_AI_KEY,
    models: [DEMO_AI_MODEL],
    respond: answerRequest,
    thinkingDelayMs: THINKING_DELAY_MS,
    chunkDelayMs: CHUNK_DELAY_MS,
  });
}

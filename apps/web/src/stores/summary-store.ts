import type { SummarizeMessageBody } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { aiApi } from '../api/ai-api.ts';
import { describeFailure, isAbortError, type DisplayFailure } from '../api/http-client.ts';

const MAX_SESSIONS = 30;

export interface SummarySession {
  /** reading：模型还没有开口；writing：正在逐字写出 */
  phase: 'reading' | 'writing' | 'completed' | 'stopped' | 'failed';
  /** 模型写出的原文，格式见 shared/ai/summary-format */
  text: string;
  /** 参与总结的邮件数；模型开口之前还不知道，为 0 */
  messageCount: number;
  isTruncated: boolean;
  serviceName: string;
  model: string;
  failure: DisplayFailure | null;
}

function createSession(): SummarySession {
  return { phase: 'reading', text: '', messageCount: 0, isTruncated: false, serviceName: '', model: '', failure: null };
}

export function isSummaryBusy({ phase }: SummarySession): boolean {
  return phase === 'reading' || phase === 'writing';
}

/** 各封邮件的总结。离开邮件时生成不会中断，回来就能看到写好的结果；只有用户主动停止才中止 */
export const useSummaryStore = defineStore('summary', () => {
  const sessions = reactive(new Map<number, SummarySession>());
  const controllers = new Map<number, AbortController>();

  function find(messageId: number | null): SummarySession | null {
    return messageId === null ? null : (sessions.get(messageId) ?? null);
  }

  /** 后端保存着完整结果，淘汰后重新打开也不会再消耗额度 */
  function evictOldest(): void {
    const oldestId = [...sessions].find(([, session]) => !isSummaryBusy(session))?.[0];
    if (sessions.size > MAX_SESSIONS && oldestId !== undefined) {
      sessions.delete(oldestId);
    }
  }

  async function receive(messageId: number, session: SummarySession, body: SummarizeMessageBody, signal: AbortSignal): Promise<void> {
    for await (const event of aiApi.summarize(messageId, body, signal)) {
      if (event.type === 'started') {
        const { serviceName, model, messageCount, isTruncated } = event;
        Object.assign(session, { phase: 'writing', serviceName, model, messageCount, isTruncated });
      } else if (event.type === 'delta') {
        session.text += event.text;
      }
    }
  }

  async function summarize(messageId: number, body: SummarizeMessageBody): Promise<void> {
    controllers.get(messageId)?.abort();
    const controller = new AbortController();
    controllers.set(messageId, controller);
    sessions.delete(messageId);
    sessions.set(messageId, createSession());
    evictOldest();
    // 从 Map 里取回的是响应式代理，直接修改它才会更新界面
    const session = sessions.get(messageId);
    if (!session) {
      return;
    }
    try {
      await receive(messageId, session, body, controller.signal);
      session.phase = 'completed';
    } catch (error) {
      const isStopped = isAbortError(error);
      session.phase = isStopped ? 'stopped' : 'failed';
      session.failure = isStopped ? null : describeFailure(error);
    } finally {
      if (controllers.get(messageId) === controller) {
        controllers.delete(messageId);
      }
    }
  }

  function stop(messageId: number): void {
    controllers.get(messageId)?.abort();
  }

  function dismiss(messageId: number): void {
    stop(messageId);
    sessions.delete(messageId);
  }

  return { find, summarize, stop, dismiss };
});

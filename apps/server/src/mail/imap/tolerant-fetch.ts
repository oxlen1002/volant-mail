import type { FetchMessageObject, FetchQueryObject, ImapFlow } from 'imapflow';
import { mapMailError } from '../mail-error-mapper.ts';

/** 一百封里混入几封坏邮件时足够定位；超过则说明服务器整体异常，继续拆分只会徒增请求 */
const MAX_REJECTIONS = 40;

interface TolerantFetchOptions {
  /** ids 是 UID；为 false 时是邮箱内的序号 */
  byUid: boolean;
  /** 单独抓取仍被拒绝时改用的精简查询；不提供则跳过这封邮件 */
  fallbackQuery?: FetchQueryObject;
}

export function listSequences(start: number, end: number): number[] {
  return Array.from({ length: Math.max(0, end - start + 1) }, (_, index) => start + index);
}

/** 连续的编号写成区间，避免命令过长 */
function formatRange(ids: readonly number[]): string {
  const [first = 0] = ids;
  const isContiguous = ids.length > 1 && ids.every((id, index) => id === first + index);
  return isContiguous ? `${first}:${ids.at(-1)}` : ids.join(',');
}

/** 断线、限流与凭据问题也可能以 NO 回复，它们与具体邮件无关，拆分重试没有意义 */
function isRejectedForContent(error: unknown, client: ImapFlow): boolean {
  const { responseStatus } = error as { responseStatus?: unknown };
  const isRejected = responseStatus === 'NO' || responseStatus === 'BAD';
  return client.usable && isRejected && mapMailError(error).code === 'MAIL_SERVER_ERROR';
}

/**
 * 抓取期间服务器随时可以插入“标记变了”的通知，例如手机上刚好把某封标为已读。
 * 通知与抓取结果是同一种回复，协议库会一并返回：它可能没有 UID，也可能属于没有请求的邮件。
 * 因此只保留请求过的邮件，同一封的多条回复合并成一条，标记以后到的为准。
 */
function combineResponses(responses: FetchMessageObject[], ids: readonly number[], byUid: boolean): FetchMessageObject[] {
  const requestedIds = new Set(ids);
  const messagesById = new Map<number, FetchMessageObject>();
  for (const response of responses) {
    const id = byUid ? response.uid : response.seq;
    if (requestedIds.has(id)) {
      messagesById.set(id, { ...messagesById.get(id), ...response });
    }
  }
  return [...messagesById.values()].filter(({ uid }) => uid !== undefined);
}

/**
 * 个别损坏的邮件会让服务器拒绝整条 FETCH（Dovecot、Exchange 都有这种情况）。
 * 被拒绝时对半拆开重试，把问题限制在那一封上；否则一封坏邮件就会让整个账户一直同步不下去。
 * 多封邮件一封都读不出时，说明是服务器整体异常，照常抛错由上层稍后重试。
 */
export async function fetchTolerantly(
  client: ImapFlow,
  ids: readonly number[],
  query: FetchQueryObject,
  { byUid, fallbackQuery }: TolerantFetchOptions,
): Promise<FetchMessageObject[]> {
  let remainingRejections = MAX_REJECTIONS;
  let hasReadableMessage = false;
  let firstRejection: unknown = null;
  const fetchRange = async (range: readonly number[], currentQuery: FetchQueryObject): Promise<FetchMessageObject[]> => {
    try {
      const responses = await client.fetchAll(formatRange(range), currentQuery, { uid: byUid });
      hasReadableMessage ||= currentQuery === query;
      return combineResponses(responses, range, byUid);
    } catch (error) {
      firstRejection ??= error;
      remainingRejections -= 1;
      if (remainingRejections <= 0 || !isRejectedForContent(error, client)) {
        throw error;
      }
      if (range.length > 1) {
        const middle = Math.ceil(range.length / 2);
        const firstHalf = await fetchRange(range.slice(0, middle), currentQuery);
        return [...firstHalf, ...(await fetchRange(range.slice(middle), currentQuery))];
      }
      return fallbackQuery && currentQuery !== fallbackQuery ? fetchRange(range, fallbackQuery) : [];
    }
  };
  const messages = ids.length > 0 ? await fetchRange(ids, query) : [];
  if (ids.length > 1 && !hasReadableMessage) {
    throw firstRejection;
  }
  return messages;
}

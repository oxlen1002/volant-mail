import type { ImapFlow, SearchObject } from 'imapflow';
import { AppError } from '../../utils/app-error.ts';

/**
 * 严格搜索：服务器拒绝或结果被截断时直接报错。
 * 删除检测以“服务器上不存在的 UID”为依据，若把残缺结果当真会误删本地邮件。
 */
async function searchStrictly(client: ImapFlow, query: SearchObject, useUid: boolean): Promise<number[]> {
  const matches = await client.search(query, { uid: useUid, strict: true });
  if (!matches) {
    throw new AppError('MAIL_SERVER_ERROR', { detail: '服务器拒绝了邮件列表查询' });
  }
  return matches;
}

export function searchUids(client: ImapFlow, query: SearchObject): Promise<number[]> {
  return searchStrictly(client, query, true);
}

export function searchSequences(client: ImapFlow, query: SearchObject): Promise<number[]> {
  return searchStrictly(client, query, false);
}

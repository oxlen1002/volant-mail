/**
 * SQLite 自带分词器不认识中文词边界，而 trigram 又查不到两个字的词。
 * 这里把中日韩文字逐字切开入库，查询时把同一个词拼成短语匹配，等价于子串搜索。
 */
const CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const SEARCHABLE_CHARACTER = /[\p{L}\p{N}]/u;
const ENDS_WITH_WORD_CHARACTER = /[\p{L}\p{N}]$/u;
const ENDS_WITH_CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u;

export function segmentForIndex(text: string): string {
  return text.normalize('NFKC').replace(CJK_CHARACTER, ' $& ').replace(/\s+/g, ' ').trim();
}

export interface SearchCriteria {
  /** FTS5 MATCH 表达式；仅使用筛选条件时为 null */
  matchExpression: string | null;
  fromKeyword: string | null;
  toKeyword: string | null;
  isRead: boolean | null;
  isStarred: boolean | null;
  hasAttachments: boolean | null;
  /** 去掉操作符后的纯文本，用于服务器端搜索 */
  plainText: string;
}

const OPERATOR_ALIASES: Record<string, 'from' | 'to' | 'subject' | 'is' | 'has'> = {
  from: 'from',
  发件人: 'from',
  to: 'to',
  收件人: 'to',
  subject: 'subject',
  主题: 'subject',
  is: 'is',
  has: 'has',
};

function toPhrase(term: string): string | null {
  if (!SEARCHABLE_CHARACTER.test(term)) {
    return null;
  }
  const segmented = segmentForIndex(term).replaceAll('"', '""');
  // 拉丁文词支持边输入边搜，因此最后一个词按前缀匹配
  const allowsPrefix = ENDS_WITH_WORD_CHARACTER.test(segmented) && !ENDS_WITH_CJK.test(segmented);
  return `"${segmented}"${allowsPrefix ? '*' : ''}`;
}

/** 引号内的空格不拆分，支持 subject:"季度 报告" */
function tokenize(query: string): string[] {
  return query.match(/[^\s"：:]+[:：]"[^"]*"|"[^"]*"|\S+/g) ?? [];
}

export function parseSearchQuery(query: string): SearchCriteria {
  const criteria: SearchCriteria = {
    matchExpression: null,
    fromKeyword: null,
    toKeyword: null,
    isRead: null,
    isStarred: null,
    hasAttachments: null,
    plainText: '',
  };
  const phrases: string[] = [];
  const plainTerms: string[] = [];

  for (const token of tokenize(query)) {
    const [, rawOperator, rawValue] = /^([^\s:："]+)[:：](.+)$/.exec(token) ?? [];
    const operator = rawOperator ? OPERATOR_ALIASES[rawOperator.toLowerCase()] : undefined;
    const value = (operator ? (rawValue ?? '') : token).replaceAll('"', '').trim();
    if (!value) {
      continue;
    }
    switch (operator) {
      case 'from':
        criteria.fromKeyword = value;
        break;
      case 'to':
        criteria.toKeyword = value;
        break;
      case 'is':
        if (value === 'unread' || value === '未读') criteria.isRead = false;
        if (value === 'read' || value === '已读') criteria.isRead = true;
        if (value === 'starred' || value === '星标') criteria.isStarred = true;
        break;
      case 'has':
        if (value.startsWith('attach') || value === '附件') criteria.hasAttachments = true;
        break;
      default: {
        const phrase = toPhrase(value);
        if (phrase) {
          phrases.push(operator === 'subject' ? `subject : ${phrase}` : phrase);
        }
        plainTerms.push(value);
      }
    }
  }

  criteria.matchExpression = phrases.length > 0 ? phrases.join(' AND ') : null;
  criteria.plainText = plainTerms.join(' ');
  return criteria;
}

/** LIKE 的通配符必须转义，配合 ESCAPE '\' 使用 */
export function toLikePattern(keyword: string): string {
  return `%${keyword.replace(/[\\%_]/g, '\\$&')}%`;
}

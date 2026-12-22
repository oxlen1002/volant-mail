import type { AiLanguage } from '@volant/shared/ai';

type Script = 'han' | 'kana' | 'hangul' | 'cyrillic' | 'thai' | 'arabic' | 'latin';

/**
 * 按文字种类判断语言，不需要词典，也不会把邮件内容发到任何地方。
 * 只能区分用不同文字书写的语言：中文与英文分得开，英文与法文分不开。
 */
const SCRIPT_PATTERNS: Readonly<Record<Script, RegExp>> = {
  han: /\p{Script=Han}/gu,
  kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu,
  hangul: /\p{Script=Hangul}/gu,
  thai: /\p{Script=Thai}/gu,
  // 拼音文字以词为单位计数，才能与一字一义的汉字相比
  cyrillic: /\p{Script=Cyrillic}+/gu,
  arabic: /\p{Script=Arabic}+/gu,
  latin: /\p{Script=Latin}+/gu,
};

const NATIVE_SCRIPTS: Readonly<Partial<Record<AiLanguage, readonly Script[]>>> = {
  'zh-Hans': ['han'],
  'zh-Hant': ['han'],
  ja: ['kana', 'han'],
  ko: ['hangul'],
  ru: ['cyrillic'],
  th: ['thai'],
  ar: ['arabic'],
};

const URL_OR_ADDRESS = /(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;
/** 假名超过汉字的这个比例就是日文；中文里偶尔夹杂的“の”不算 */
const JAPANESE_KANA_SHARE = 0.1;
/** 太短的邮件判断不准，也没有必要主动建议翻译 */
const MIN_SUGGESTED_LENGTH = 60;

function countScripts(text: string): Record<Script, number> {
  const counts = {} as Record<Script, number>;
  for (const [script, pattern] of Object.entries(SCRIPT_PATTERNS) as Array<[Script, RegExp]>) {
    counts[script] = text.match(pattern)?.length ?? 0;
  }
  return counts;
}

function isWrittenIn(text: string, language: AiLanguage): boolean {
  const nativeScripts = NATIVE_SCRIPTS[language];
  if (!nativeScripts) {
    return false;
  }
  const counts = countScripts(text);
  const isJapanese = counts.kana > counts.han * JAPANESE_KANA_SHARE;
  if (isJapanese !== (language === 'ja') && counts.kana + counts.han > 0) {
    return false;
  }
  const nativeCount = nativeScripts.reduce((total, script) => total + counts[script], 0);
  const totalCount = Object.values(counts).reduce((total, count) => total + count, 0);
  return nativeCount * 2 >= totalCount;
}

/** 只有数字、符号、网址，或本来就是目标语言的文字，都不需要翻译 */
export function needsTranslation(text: string, language: AiLanguage): boolean {
  const meaningfulText = text.replace(URL_OR_ADDRESS, ' ');
  return /\p{L}/u.test(meaningfulText) && !isWrittenIn(meaningfulText, language);
}

/** 是否值得主动建议翻译。目标语言使用拉丁字母时无法判断是不是外文，宁可不提 */
export function isLikelyForeign(text: string, language: AiLanguage): boolean {
  return language in NATIVE_SCRIPTS && text.trim().length >= MIN_SUGGESTED_LENGTH && needsTranslation(text, language);
}

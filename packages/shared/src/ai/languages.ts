export const AI_LANGUAGES = [
  'zh-Hans',
  'zh-Hant',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'pt',
  'it',
  'ru',
  'vi',
  'th',
  'ar',
] as const;

/** 总结与译文使用的语言 */
export type AiLanguage = (typeof AI_LANGUAGES)[number];

/** 界面显示的名称；promptName 是写进提示词的英文名，各家模型都能准确理解 */
export const AI_LANGUAGE_NAMES: Readonly<Record<AiLanguage, { label: string; promptName: string }>> = {
  'zh-Hans': { label: '简体中文', promptName: 'Simplified Chinese' },
  'zh-Hant': { label: '繁體中文', promptName: 'Traditional Chinese' },
  en: { label: 'English', promptName: 'English' },
  ja: { label: '日本語', promptName: 'Japanese' },
  ko: { label: '한국어', promptName: 'Korean' },
  fr: { label: 'Français', promptName: 'French' },
  de: { label: 'Deutsch', promptName: 'German' },
  es: { label: 'Español', promptName: 'Spanish' },
  pt: { label: 'Português', promptName: 'Portuguese' },
  it: { label: 'Italiano', promptName: 'Italian' },
  ru: { label: 'Русский', promptName: 'Russian' },
  vi: { label: 'Tiếng Việt', promptName: 'Vietnamese' },
  th: { label: 'ไทย', promptName: 'Thai' },
  ar: { label: 'العربية', promptName: 'Arabic' },
};

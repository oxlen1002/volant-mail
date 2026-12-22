import { createStampOutline, type StampOutlineOptions } from '../utils/stamp-outline.ts';

export interface StampFormat extends StampOutlineOptions {
  /** 带齿孔的外形路径 */
  outline: string;
}

function defineFormat(options: StampOutlineOptions): StampFormat {
  return { ...options, outline: createStampOutline(options) };
}

/** 完整邮票：文字清晰可读，用于选择服务商与信封 */
export const FULL_STAMP = defineFormat({ width: 144, height: 168, columns: 12, rows: 14, holeRadius: 3.3 });
/** 小邮票：去掉文字、放大图案，用于列表与侧栏 */
export const MINI_STAMP = defineFormat({ width: 48, height: 56, columns: 6, rows: 7, holeRadius: 2.1 });

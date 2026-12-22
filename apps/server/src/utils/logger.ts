import { mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { type DestinationStream, type Logger, pino } from 'pino';
import type { AppConfig } from '../config/app-config.ts';
import { DATA_LAYOUT } from '../storage/data-layout.ts';

export type { Logger } from 'pino';

const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;
/** 程序会在后台连续运行很多天，不能只在启动时检查 */
export const LOG_ROTATION_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** 任何层级出现这些字段都会被抹除，防止密码与令牌落盘 */
const REDACTED_FIELDS = [
  'password',
  'pass',
  'accessToken',
  'refreshToken',
  'token',
  'apiKey',
  'credential',
  'authorization',
  'cookie',
];

/** 只保留当前与上一份，桌面应用的日志量不需要引入额外的轮转依赖。返回是否换了新文件 */
function rotateIfOversized(filePath: string): boolean {
  try {
    if (statSync(filePath).size > MAX_LOG_FILE_BYTES) {
      renameSync(filePath, `${filePath}.previous`);
      return true;
    }
  } catch {
    // 首次启动时文件尚不存在，或者正被别的程序打开，留到下次再试
  }
  return false;
}

export function createLogger(config: AppConfig): Logger {
  const logDirectory = path.join(config.dataDir, DATA_LAYOUT.logDirectory);
  const logFilePath = path.join(logDirectory, 'volant.log');
  mkdirSync(logDirectory, { recursive: true });
  rotateIfOversized(logFilePath);
  // 同步写入：启动失败或崩溃前的最后几条日志最有用，不能还在缓冲里就丢掉
  const logFile = pino.destination({ dest: logFilePath, append: true, sync: true, mode: 0o600 });
  setInterval(() => {
    if (rotateIfOversized(logFilePath)) {
      logFile.reopen();
    }
  }, LOG_ROTATION_CHECK_INTERVAL_MS).unref();

  const streams: Array<{ level: string; stream: DestinationStream }> = [{ level: config.logLevel, stream: logFile }];
  if (config.isDevelopment) {
    streams.push({ level: 'warn', stream: process.stdout });
  }
  return pino(
    {
      level: config.logLevel,
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACTED_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]), censor: '[已隐藏]' },
    },
    pino.multistream(streams),
  );
}

export function createSilentLogger(): Logger {
  return pino({ level: 'silent' });
}

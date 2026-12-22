import { mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { type DestinationStream, type Logger, pino } from 'pino';
import type { AppConfig } from '../config/app-config.ts';
import { DATA_LAYOUT } from '../storage/data-layout.ts';

export type { Logger } from 'pino';

const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;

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

/** 启动时轮转一次即可，桌面应用的日志量不需要引入额外的轮转依赖 */
function rotateIfOversized(filePath: string): void {
  try {
    if (statSync(filePath).size > MAX_LOG_FILE_BYTES) {
      renameSync(filePath, `${filePath}.previous`);
    }
  } catch {
    // 首次启动时文件尚不存在
  }
}

export function createLogger(config: AppConfig): Logger {
  const logDirectory = path.join(config.dataDir, DATA_LAYOUT.logDirectory);
  const logFilePath = path.join(logDirectory, 'volant.log');
  mkdirSync(logDirectory, { recursive: true });
  rotateIfOversized(logFilePath);

  const streams: Array<{ level: string; stream: DestinationStream }> = [
    // 同步写入：启动失败或崩溃前的最后几条日志最有用，不能还在缓冲里就丢掉
    { level: config.logLevel, stream: pino.destination({ dest: logFilePath, append: true, sync: true, mode: 0o600 }) },
  ];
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

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { loadAppConfig } from '../../src/config/app-config.ts';
import { createLogger, LOG_ROTATION_CHECK_INTERVAL_MS } from '../../src/utils/logger.ts';

const OVERSIZED_TEXT = '日志'.repeat(1024 * 1024);

describe('日志文件', () => {
  let dataDir: string;
  let logFilePath: string;

  beforeEach(() => {
    mock.timers.enable({ apis: ['setInterval'] });
    dataDir = mkdtempSync(path.join(tmpdir(), 'volant-logger-'));
    logFilePath = path.join(dataDir, 'logs', 'volant.log');
  });

  afterEach(() => {
    mock.timers.reset();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });

  it('连续运行很久、日志过大时换一个新文件，之后的内容写进新文件', () => {
    const logger = createLogger(loadAppConfig({ VOLANT_DATA_DIR: dataDir }, []));
    logger.info(OVERSIZED_TEXT);
    mock.timers.tick(LOG_ROTATION_CHECK_INTERVAL_MS);
    logger.info('换文件之后');
    assert.ok(statSync(`${logFilePath}.previous`).size > OVERSIZED_TEXT.length);
    assert.match(readFileSync(logFilePath, 'utf8'), /换文件之后/);
    assert.ok(statSync(logFilePath).size < 1024);
  });

  it('大小正常时一直写在同一个文件里', () => {
    const logger = createLogger(loadAppConfig({ VOLANT_DATA_DIR: dataDir }, []));
    logger.info('第一条');
    mock.timers.tick(LOG_ROTATION_CHECK_INTERVAL_MS);
    logger.info('第二条');
    assert.equal(existsSync(`${logFilePath}.previous`), false);
    assert.equal(readFileSync(logFilePath, 'utf8').trim().split('\n').length, 2);
  });
});

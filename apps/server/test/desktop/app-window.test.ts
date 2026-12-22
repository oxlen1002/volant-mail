import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { getWindowProfileDir, resolveWindowCommand } from '../../src/desktop/app-window.ts';

const LAUNCH_URL = 'http://localhost:27460/launch?token=abc';
const BROWSER_PATH = 'C:/browser.exe';

describe('应用窗口的启动参数', () => {
  let dataDir: string;

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'volant-window-'));
  });

  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  async function saveBrowserPreferences(content: string): Promise<void> {
    const directory = path.join(getWindowProfileDir(dataDir), 'Default');
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'Preferences'), content);
  }

  function hasDefaultSize(): boolean {
    const command = resolveWindowCommand(LAUNCH_URL, dataDir, BROWSER_PATH);
    return command?.windowArguments.some((argument) => argument.startsWith('--window-size=')) ?? false;
  }

  it('使用独立的资料目录，不显示地址栏', () => {
    const command = resolveWindowCommand(LAUNCH_URL, dataDir, BROWSER_PATH);
    assert.equal(command?.browserPath, BROWSER_PATH);
    assert.deepEqual(command.windowArguments.slice(0, 2), [`--app=${LAUNCH_URL}`, `--user-data-dir=${path.join(dataDir, 'window-profile')}`]);
  });

  it('第一次打开时给出合适的大小', () => {
    assert.equal(hasDefaultSize(), true);
  });

  it('浏览器记住过位置与大小之后不再指定，否则会盖掉用户的调整', async () => {
    await saveBrowserPreferences(JSON.stringify({ browser: { app_window_placement: { 'localhost_/launch': { left: 40, maximized: false } } } }));
    assert.equal(hasDefaultSize(), false);
  });

  it('只记住过旧地址的窗口，或设置文件已经损坏时，按第一次打开处理', async () => {
    await saveBrowserPreferences(JSON.stringify({ browser: { app_window_placement: { '127': { '0': {} } } } }));
    assert.equal(hasDefaultSize(), true);
    await saveBrowserPreferences('{"browser":');
    assert.equal(hasDefaultSize(), true);
  });
});

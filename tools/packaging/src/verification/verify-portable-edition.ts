import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PRODUCT_LATIN_NAME } from '@volant/shared/brand';
import { check, measureDirectoryBytes, measureMs } from './check.ts';
import { IsolatedWorkspace } from './isolated-workspace.ts';
import { ProgramUnderCheck } from './program-under-check.ts';
import { checkUsage } from './usage-check.ts';

const OUTDATED_PACKAGE = 'application-0.0.1-outdated';
const CLEANUP_TIMEOUT_MS = 5_000;
const CLEANUP_CHECK_INTERVAL_MS = 50;

export interface PortableEditionReport {
  firstLaunchMs: number;
  laterLaunchMs: number;
  unpackedBytes: number;
}

/** 清理在窗口打开之后进行，不拖慢启动，因此要稍等片刻 */
async function checkOutdatedRemoval(program: ProgramUnderCheck): Promise<void> {
  await mkdir(path.join(program.programDir, OUTDATED_PACKAGE));
  await program.launch();
  const deadline = Date.now() + CLEANUP_TIMEOUT_MS;
  while ((await readdir(program.programDir)).includes(OUTDATED_PACKAGE)) {
    if (Date.now() > deadline) {
      throw new Error('旧版本没有被清理');
    }
    await delay(CLEANUP_CHECK_INTERVAL_MS);
  }
}

export async function verifyPortableEdition(executablePath: string): Promise<PortableEditionReport> {
  const workspace = await IsolatedWorkspace.create();
  const program = new ProgramUnderCheck(
    { launcherPath: executablePath, doubleClickPath: executablePath, programDir: path.join(workspace.programsDir, PRODUCT_LATIN_NAME) },
    workspace,
  );
  try {
    const firstLaunchMs = await check('首次启动', () => measureMs(() => program.launch()));
    const { laterLaunchMs } = await checkUsage(program);
    await check('启动后清理旧版本', () => checkOutdatedRemoval(program));
    return { firstLaunchMs, laterLaunchMs, unpackedBytes: await measureDirectoryBytes(program.programDir) };
  } finally {
    await program.stopService();
    await workspace.remove();
  }
}

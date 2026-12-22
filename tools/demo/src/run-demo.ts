import { fileURLToPath } from 'node:url';
import { startDemoEnvironment } from './demo-environment.ts';

/** 体验数据与正式数据完全分开，每次启动都重新生成 */
const DEMO_DATA_DIR = fileURLToPath(new URL('../../../.volant-demo/', import.meta.url));

const environment = await startDemoEnvironment({ dataDir: DEMO_DATA_DIR, requestExit: () => void exit() });

async function exit(): Promise<void> {
  await environment.stop();
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => void exit());
}

const isWindowOpen = environment.config.shouldOpenWindow && (await environment.application.openWindow());
if (!isWindowOpen) {
  console.log(`离线体验已启动，请在浏览器打开：\n${environment.application.launchUrl}\n按 Ctrl+C 退出。`);
}

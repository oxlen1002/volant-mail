import { APP_VERSION } from '../config/app-config.ts';

const HEALTH_CHECK_TIMEOUT_MS = 3_000;

interface HealthResponse {
  data?: { version?: string } | null;
}

/** 按数字比较每一段：1.10.0 晚于 1.9.0 */
export function isEarlierVersion(version: string, reference: string): boolean {
  return version.localeCompare(reference, 'en', { numeric: true }) < 0;
}

/**
 * 正在运行的实例是否来自更早的版本。程序会一直留在后台，更新后不由新版接手的话，用户打开的始终是旧版。
 * 问不到结果时按“不是”处理：请它退出是不可撤回的，不能凭猜测进行。
 */
export async function isEarlierInstance(launchUrl: string): Promise<boolean> {
  try {
    const response = await fetch(new URL('/api/health', launchUrl), { signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS) });
    const { data } = (await response.json()) as HealthResponse;
    // 1.0.0 的健康检查里还没有版本号
    return response.ok && isEarlierVersion(data?.version ?? '0', APP_VERSION);
  } catch {
    return false;
  }
}

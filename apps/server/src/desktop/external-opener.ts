import { AppError } from '../utils/app-error.ts';
import { startIndependentProcess } from './independent-process.ts';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

function resolveOpenCommand(url: string): [command: string, commandArguments: string[]] {
  switch (process.platform) {
    case 'win32':
      return ['rundll32', ['url.dll,FileProtocolHandler', url]];
    case 'darwin':
      return ['open', [url]];
    default:
      return ['xdg-open', [url]];
  }
}

/**
 * 用系统默认浏览器打开链接，邮件里的网页因此与 Volant Mail 窗口的登录态完全隔离。
 * 不经过命令行解释器，且只放行网页协议，邮件内容无法借此执行本地程序。
 */
export function openInSystemBrowser(rawUrl: string): Promise<void> {
  const url = URL.parse(rawUrl);
  if (!url || !ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new AppError('VALIDATION_FAILED', { message: '只能打开网页链接' });
  }
  const [command, commandArguments] = resolveOpenCommand(url.href);
  return startIndependentProcess(command, commandArguments, { isHidden: true });
}

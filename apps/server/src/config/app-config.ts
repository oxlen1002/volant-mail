import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAIL_POLICY } from './mail-policy.ts';

export const APP_ID = 'volant-mail';
export const DEFAULT_DATA_DIR_NAME = '.volant-mail';
export const APP_VERSION = '1.1.1';

const DEFAULT_PORT = 27460;
const WEB_DEV_SERVER_PORT = 27461;

export type KeyStorage = 'system-keychain' | 'local-file';

export interface MicrosoftEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  graphSendMailUrl: string;
}

export interface GoogleEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  gmailSendUrl: string;
}

export interface AppConfig {
  port: number;
  dataDir: string;
  webDistDir: string;
  isDevelopment: boolean;
  shouldOpenWindow: boolean;
  /** 由打包后的桌面程序启动：窗口、托盘与通知都交给它，双方经标准输入输出通信，见 desktop/desktop-host.ts */
  hasDesktopHost: boolean;
  logLevel: string;
  keyStorage: KeyStorage;
  /** 开发模式下由 Vite 提供页面，需要额外信任它的来源 */
  webDevServerPort: number | null;
  microsoft: MicrosoftEndpoints;
  google: GoogleEndpoints;
  /** 发信后分几次检查服务器是否已自动存档；作为配置注入，便于自动化测试缩短等待 */
  sentCopyCheckDelaysMs: readonly number[];
}

function readPort(rawPort: string | undefined): number {
  if (!rawPort) {
    return DEFAULT_PORT;
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`VOLANT_PORT 不是有效端口：${rawPort}`);
  }
  return port;
}

/** 所有环境变量集中在这里读取，其余模块只依赖 AppConfig */
export function loadAppConfig(
  environment: NodeJS.ProcessEnv = process.env,
  commandArguments: string[] = process.argv.slice(2),
): AppConfig {
  const isDevelopment = commandArguments.includes('--dev');
  const microsoftAuthority = environment.VOLANT_MICROSOFT_AUTHORITY ?? 'https://login.microsoftonline.com/common';
  return {
    port: readPort(environment.VOLANT_PORT),
    dataDir: path.resolve(environment.VOLANT_DATA_DIR ?? path.join(homedir(), DEFAULT_DATA_DIR_NAME)),
    // 打包后后端合并成一个文件，相对源码的位置不再成立，由启动器告知
    webDistDir: environment.VOLANT_WEB_DIST_DIR ?? fileURLToPath(new URL('../../../web/dist', import.meta.url)),
    isDevelopment,
    shouldOpenWindow: !commandArguments.includes('--no-window'),
    hasDesktopHost: environment.VOLANT_DESKTOP_HOST === '1',
    logLevel: environment.VOLANT_LOG_LEVEL ?? 'info',
    keyStorage: environment.VOLANT_KEY_STORAGE === 'local-file' ? 'local-file' : 'system-keychain',
    webDevServerPort: isDevelopment ? WEB_DEV_SERVER_PORT : null,
    microsoft: {
      authorizeUrl: `${microsoftAuthority}/oauth2/v2.0/authorize`,
      tokenUrl: `${microsoftAuthority}/oauth2/v2.0/token`,
      graphSendMailUrl: environment.VOLANT_MICROSOFT_GRAPH_SEND_URL ?? 'https://graph.microsoft.com/v1.0/me/sendMail',
    },
    google: {
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      gmailSendUrl: 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
    },
    sentCopyCheckDelaysMs: MAIL_POLICY.delivery.sentCopyCheckDelaysMs,
  };
}

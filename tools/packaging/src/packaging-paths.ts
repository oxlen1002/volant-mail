import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGING_DIR = fileURLToPath(new URL('..', import.meta.url));

export const PROJECT_DIR = path.resolve(PACKAGING_DIR, '..', '..');
export const WEB_DIR = path.join(PROJECT_DIR, 'apps', 'web');
export const SERVER_ENTRY = path.join(PROJECT_DIR, 'apps', 'server', 'src', 'main.ts');
export const ICON_FILE = path.join(PROJECT_DIR, 'tools', 'maintenance', 'assets', 'volant-mail.ico');
export const NATIVE_SOURCE_DIR = path.join(PACKAGING_DIR, 'native');
export const LICENSE_FILE = path.join(PROJECT_DIR, 'LICENSE');
/** 成品里的许可文件：本项目自己的许可证，以及所用开源软件的声明。分发时两份都必须随附 */
export const PACKAGED_LICENSE_NAME = 'LICENSE.txt';
export const PACKAGED_NOTICES_NAME = 'THIRD-PARTY-NOTICES.txt';
export const DEFAULT_OUTPUT_DIR = path.join(PROJECT_DIR, 'release');
/** 可以随时删除，只影响下一次打包的用时 */
export const CACHE_DIR = path.join(PACKAGING_DIR, '.cache');

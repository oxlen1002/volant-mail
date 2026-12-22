import { createRequire } from 'node:module';

/**
 * 打包时用来替换 @napi-rs/keyring 的入口。原来的入口会按操作系统与处理器逐个查找原生模块，
 * 成品里只有一个，并且与程序放在同一目录。
 */
const nativeModule = createRequire(import.meta.url)('./keyring.node') as { Entry: unknown };

export const Entry = nativeModule.Entry;

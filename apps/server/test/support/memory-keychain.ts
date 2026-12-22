import type { Keychain } from '../../src/security/master-key-store.ts';

/** 只存在于内存里的钥匙串，测试绝不触碰系统里真实的凭据。条目以“服务名/账户名”为键 */
export function createMemoryKeychain(entries: Record<string, string> = {}): { keychain: Keychain; entries: Record<string, string> } {
  return {
    entries,
    keychain: {
      read: ({ service, account }) => entries[`${service}/${account}`] ?? null,
      write: ({ service, account }, secret) => {
        entries[`${service}/${account}`] = secret;
      },
      remove: ({ service, account }) => {
        delete entries[`${service}/${account}`];
      },
    },
  };
}

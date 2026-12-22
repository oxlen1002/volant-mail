import { createHash } from 'node:crypto';

/** 逐项写入长度再写入内容，避免 ["ab", "c"] 与 ["a", "bc"] 得到同一个结果 */
export function createContentHash(parts: readonly string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(`${part.length}:`).update(part);
  }
  return hash.digest('base64url');
}

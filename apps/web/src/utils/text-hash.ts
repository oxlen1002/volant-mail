/** 同一文本始终得到同一数字，用来稳定地分配颜色与邮戳角度。FNV-1a 逐字混合，最后再充分打散 */
export function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  // 相近的地址只差几位；不打散的话，对颜色数量取模后会挤在少数几种颜色上
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

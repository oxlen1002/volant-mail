import type { FastifyReply } from 'fastify';

/**
 * 允许在窗口内直接显示的类型。
 * SVG 与 HTML 可以携带脚本，一律按下载处理，否则恶意附件会以本站身份执行。
 */
const INLINE_CONTENT_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/avif',
  'image/x-icon',
  'application/pdf',
]);

interface ContentDescription {
  fileName: string;
  contentType: string;
  /** 用户明确要求下载时为 false */
  isInlineRequested: boolean;
}

/** 同时给出 ASCII 与 UTF-8 两种写法（RFC 6266），中文文件名在各浏览器下都能正确保存 */
function formatDisposition(kind: 'inline' | 'attachment', fileName: string): string {
  const asciiName = fileName.replace(/[^\u0020-\u007e]|["\\%]/g, '_');
  const encodedName = encodeURIComponent(fileName).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`;
}

/** 附件内容完全不可信：禁止类型嗅探、禁止脚本，并只对白名单类型允许内联显示 */
export function applyContentHeaders(reply: FastifyReply, { fileName, contentType, isInlineRequested }: ContentDescription): FastifyReply {
  const normalizedType = contentType.toLowerCase();
  const canDisplayInline = isInlineRequested && INLINE_CONTENT_TYPES.has(normalizedType);
  reply
    .type(canDisplayInline ? normalizedType : 'application/octet-stream')
    .header('Content-Disposition', formatDisposition(canDisplayInline ? 'inline' : 'attachment', fileName))
    .header('X-Content-Type-Options', 'nosniff')
    // 编号永不复用，内容不会变化，可以放心长期缓存
    .header('Cache-Control', 'private, max-age=31536000, immutable');
  if (normalizedType !== 'application/pdf') {
    // 浏览器内置的 PDF 阅读器在 sandbox 下无法加载，它自身已运行在隔离环境中
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
  }
  return reply;
}

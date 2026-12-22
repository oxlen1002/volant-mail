import type { IconName } from '../constants/icons.ts';

export interface FileKind {
  icon: IconName;
  label: string;
  /** 图标颜色，沿用各类文档约定俗成的色相 */
  tint: string;
}

const FALLBACK_KIND: FileKind = { icon: 'file', label: '文件', tint: 'light-dark(#5b6b68, #a3b2ae)' };

const KIND_BY_EXTENSION: ReadonlyArray<{ extensions: readonly string[]; kind: FileKind }> = [
  { extensions: ['pdf'], kind: { icon: 'file-pdf', label: 'PDF', tint: 'light-dark(#b8321f, #ff9b88)' } },
  { extensions: ['doc', 'docx', 'rtf', 'odt', 'wps', 'pages'], kind: { icon: 'file-doc', label: '文档', tint: 'light-dark(#1f5ca8, #8fbcf2)' } },
  { extensions: ['xls', 'xlsx', 'csv', 'ods', 'et', 'numbers'], kind: { icon: 'file-xls', label: '表格', tint: 'light-dark(#1f7a4d, #86d3a8)' } },
  { extensions: ['ppt', 'pptx', 'odp', 'dps', 'key'], kind: { icon: 'file-ppt', label: '演示文稿', tint: 'light-dark(#b4551a, #f0a878)' } },
  { extensions: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'], kind: { icon: 'file-archive', label: '压缩包', tint: 'light-dark(#7a6212, #dcc06d)' } },
  { extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'heic', 'svg', 'ico', 'tif', 'tiff'], kind: { icon: 'file-image', label: '图片', tint: 'light-dark(#76418a, #d3a6e4)' } },
  { extensions: ['txt', 'md', 'log', 'json', 'xml', 'html', 'htm', 'yml', 'yaml', 'vcf'], kind: { icon: 'file-text', label: '文本', tint: 'light-dark(#475754, #aebbb8)' } },
  { extensions: ['ics'], kind: { icon: 'calendar-blank', label: '日程', tint: 'light-dark(#0f5c55, #7fc8bc)' } },
  { extensions: ['eml', 'msg'], kind: { icon: 'envelope-simple', label: '邮件', tint: 'light-dark(#0f5c55, #7fc8bc)' } },
];

const PREVIEWABLE_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif']);

export function getFileExtension(fileName: string): string {
  const separatorIndex = fileName.lastIndexOf('.');
  return separatorIndex <= 0 ? '' : fileName.slice(separatorIndex + 1).toLowerCase();
}

export function getFileKind(fileName: string): FileKind {
  const extension = getFileExtension(fileName);
  return KIND_BY_EXTENSION.find(({ extensions }) => extensions.includes(extension))?.kind ?? FALLBACK_KIND;
}

/** 与服务端允许内联显示的图片类型一致；SVG 可以携带脚本，不在其中 */
export function isPreviewableImage(contentType: string): boolean {
  return PREVIEWABLE_IMAGE_TYPES.has(contentType.toLowerCase());
}

export function isPdf(contentType: string, fileName: string): boolean {
  return contentType.toLowerCase() === 'application/pdf' || getFileExtension(fileName) === 'pdf';
}

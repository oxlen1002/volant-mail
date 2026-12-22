const UNSAFE_CHARACTERS = /[\u0000-\u001f\u007f<>:"|?*]/g;
/** 从右向左书写的控制符能让 .exe 文件看起来以 .jpg 结尾，必须剔除 */
const BIDI_CONTROLS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const MAX_FILE_NAME_LENGTH = 180;

/** 文件名来自外部邮件或上传，只保留最后一段并去掉各系统不允许的字符 */
export function sanitizeFileName(fileName: string, fallback: string): string {
  const baseName = fileName.split(/[\\/]/).at(-1) ?? '';
  const safeName = baseName.replace(BIDI_CONTROLS, '').replace(UNSAFE_CHARACTERS, '_').replace(/^\.+/, '').trim();
  if (!safeName) {
    return fallback;
  }
  if (safeName.length <= MAX_FILE_NAME_LENGTH) {
    return safeName;
  }
  const extension = /\.[^.]{1,12}$/.exec(safeName)?.[0] ?? '';
  return safeName.slice(0, MAX_FILE_NAME_LENGTH - extension.length) + extension;
}

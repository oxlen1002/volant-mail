import type { StorageNamespace } from 'imapkit';

/** IMAP 使用改良版 UTF-7 表示非 ASCII 文件夹名（RFC 3501 5.1.3） */
export function encodeMailboxName(name: string): string {
  return name.replace(/&/g, '&-').replace(/[^\u0020-\u007e]+/g, (segment) => {
    const utf16BigEndian = Buffer.from(segment, 'utf16le').swap16();
    return `&${utf16BigEndian.toString('base64').replace(/=+$/, '').replaceAll('/', ',')}-`;
  });
}

type StorageTree = Record<string, StorageNamespace>;
type FolderEntry = [name: string, specialUse?: string];

function buildTree(entries: FolderEntry[]): StorageTree {
  return {
    INBOX: {},
    '': {
      separator: '/',
      folders: Object.fromEntries(
        entries.map(([name, specialUse]) => [
          encodeMailboxName(name),
          specialUse ? { 'special-use': specialUse } : {},
        ]),
      ),
    },
  };
}

/** 各服务商真实使用的文件夹命名，用来检验角色识别 */
export const FOLDER_LAYOUTS = {
  standard: buildTree([
    ['Sent', '\\Sent'],
    ['Drafts', '\\Drafts'],
    ['Archive', '\\Archive'],
    ['Junk', '\\Junk'],
    ['Trash', '\\Trash'],
  ]),
  netease: buildTree([
    ['草稿箱', '\\Drafts'],
    ['已发送', '\\Sent'],
    ['已删除', '\\Trash'],
    ['垃圾邮件', '\\Junk'],
    ['病毒文件夹'],
    ['广告邮件'],
    ['订阅邮件'],
  ]),
  qq: buildTree([
    ['Sent Messages', '\\Sent'],
    ['Drafts', '\\Drafts'],
    ['Deleted Messages', '\\Trash'],
    ['Junk', '\\Junk'],
  ]),
  /** 飞书不声明 SPECIAL-USE，只能靠名称识别 */
  unmarked: buildTree([['已发送'], ['草稿箱'], ['已归档'], ['垃圾邮件'], ['已删除']]),
} satisfies Record<string, StorageTree>;

export type FolderLayoutName = keyof typeof FOLDER_LAYOUTS;

import { encodeMailboxName, type FolderLayoutName } from '@volant/mail-sandbox';
import type { ProviderId } from '@volant/shared/providers';

export type DemoFolder = 'inbox' | 'sent' | 'drafts' | 'archive' | 'junk' | 'trash' | 'newsletters';

export interface DemoAccount {
  email: string;
  displayName: string;
  providerId: ProviderId;
  layout: FolderLayoutName;
  savesSentCopy: boolean;
  /** 各家服务器的文件夹命名不同，也不一定齐全 */
  folderPaths: Partial<Record<DemoFolder, string>>;
  signatureHtml: string;
}

/** 只在本机回环地址上有效，不对应任何真实邮箱；.example 是保留给示例使用的域名 */
export const DEMO_PASSWORD = 'volant-offline-demo';

const STANDARD_FOLDERS: DemoAccount['folderPaths'] = { inbox: 'INBOX', sent: 'Sent', drafts: 'Drafts', archive: 'Archive', junk: 'Junk', trash: 'Trash' };

export const DEMO_ACCOUNTS = {
  personal: {
    email: 'linzhou@163.example',
    displayName: '林舟',
    providerId: 'netease-163',
    layout: 'netease',
    savesSentCopy: false,
    folderPaths: {
      inbox: 'INBOX',
      sent: encodeMailboxName('已发送'),
      drafts: encodeMailboxName('草稿箱'),
      newsletters: encodeMailboxName('订阅邮件'),
      junk: encodeMailboxName('垃圾邮件'),
      trash: encodeMailboxName('已删除'),
    },
    signatureHtml: '<div>林舟</div>',
  },
  work: {
    email: 'linzhou@yunshan.example',
    displayName: '林舟 · 云杉设计',
    providerId: 'tencent-exmail',
    layout: 'standard',
    savesSentCopy: false,
    folderPaths: STANDARD_FOLDERS,
    signatureHtml: '<div><b>林舟</b> · 产品设计</div><div style="color:#687471;font-size:12px">云杉设计 · 上海市徐汇区漕溪北路 18 号</div>',
  },
  global: {
    email: 'lin.zhou@gmail.example',
    displayName: 'Lin Zhou',
    providerId: 'gmail',
    layout: 'standard',
    savesSentCopy: true,
    folderPaths: STANDARD_FOLDERS,
    signatureHtml: '<div>Lin Zhou</div>',
  },
  social: {
    email: '10086420@qq.example',
    displayName: '舟舟',
    providerId: 'qq',
    layout: 'qq',
    savesSentCopy: false,
    folderPaths: { inbox: 'INBOX', sent: 'Sent Messages', drafts: 'Drafts', junk: 'Junk', trash: 'Deleted Messages' },
    signatureHtml: '',
  },
} satisfies Record<string, DemoAccount>;

export type DemoAccountKey = keyof typeof DEMO_ACCOUNTS;

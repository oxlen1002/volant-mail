/**
 * 数据目录第一层的全部内容，各模块的存放位置都从这里取。
 * 卸载时按这份清单清空数据，漏登记的文件会留在用户的电脑上。
 */
export const DATA_LAYOUT = {
  databaseFile: 'mail.db',
  masterKeyFile: 'master.key',
  logDirectory: 'logs',
  windowProfileDirectory: 'window-profile',
  draftAttachmentDirectory: 'draft-attachments',
  pendingSentCopyDirectory: 'pending-sent-copies',
} as const;

/** SQLite 运行期间与数据库并存的文件，正常退出后会自动消失 */
export const DATABASE_COMPANION_SUFFIXES = ['-wal', '-shm', '-journal'] as const;

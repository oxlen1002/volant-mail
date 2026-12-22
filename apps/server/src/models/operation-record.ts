interface FolderOperation {
  folderId: number;
  /**
   * 提交时文件夹的 UIDVALIDITY。执行前必须再次比对：
   * 服务器重建文件夹后 UID 会重新分配，沿用旧编号可能误删另一封邮件。
   */
  uidValidity: string;
}

/** 本地已生效、等待同步到服务器的操作。断网时保留在队列中，恢复连接后继续执行 */
export type OperationPayload = FolderOperation &
  (
    | { kind: 'update-flags'; uids: number[]; add: string[]; remove: string[] }
    /** 把 throughUid 及更早的邮件全部标为已读，包含尚未缓存到本地的部分 */
    | { kind: 'mark-all-read'; throughUid: number }
    | { kind: 'move'; uids: number[]; targetFolderId: number }
    | { kind: 'delete'; uids: number[] }
  );

export interface OperationRecord {
  id: number;
  batchId: string;
  accountId: string;
  payload: OperationPayload;
  executeAt: number;
  attemptCount: number;
}

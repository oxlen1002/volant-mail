import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DATA_LAYOUT } from '../storage/data-layout.ts';
import { AppError } from '../utils/app-error.ts';

/** 边写边计数，超限立即中断，不会先把超大文件写满磁盘再报错 */
function createByteCounter(maxBytes: number): Transform & { byteCount: number } {
  const counter = Object.assign(
    new Transform({
      transform(streamChunk: Buffer, _encoding, callback) {
        counter.byteCount += streamChunk.length;
        callback(counter.byteCount > maxBytes ? new AppError('ATTACHMENT_TOO_LARGE') : null, streamChunk);
      },
    }),
    { byteCount: 0 },
  );
  return counter;
}

/** 草稿附件的磁盘存储。文件以随机编号命名，用户提供的文件名只存在数据库里 */
export class DraftAttachmentStore {
  readonly #dataDir: string;

  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  async save(
    location: { draftId: string; attachmentId: string },
    content: Readable,
    maxBytes: number,
  ): Promise<{ storagePath: string; sizeBytes: number }> {
    const storagePath = path.posix.join(DATA_LAYOUT.draftAttachmentDirectory, location.draftId, location.attachmentId);
    const filePath = this.resolve(storagePath);
    const counter = createByteCounter(maxBytes);
    await mkdir(path.dirname(filePath), { recursive: true });
    try {
      await pipeline(content, counter, createWriteStream(filePath));
    } catch (error) {
      await rm(filePath, { force: true });
      throw error;
    }
    return { storagePath, sizeBytes: counter.byteCount };
  }

  resolve(storagePath: string): string {
    return path.join(this.#dataDir, ...storagePath.split('/'));
  }

  async remove(storagePath: string): Promise<void> {
    await rm(this.resolve(storagePath), { force: true });
  }

  async removeDraft(draftId: string): Promise<void> {
    await rm(path.join(this.#dataDir, DATA_LAYOUT.draftAttachmentDirectory, draftId), { recursive: true, force: true });
  }

  /** 移除账户会级联删除草稿记录，启动时顺带清理遗留文件 */
  async removeOrphans(knownDraftIds: Set<string>): Promise<void> {
    const directoryNames = await readdir(path.join(this.#dataDir, DATA_LAYOUT.draftAttachmentDirectory)).catch(() => []);
    for (const draftId of directoryNames.filter((name) => !knownDraftIds.has(name))) {
      await this.removeDraft(draftId);
    }
  }
}

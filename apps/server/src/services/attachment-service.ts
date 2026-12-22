import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import type { ImapFlow } from 'imapflow';
import { MAIL_POLICY } from '../config/mail-policy.ts';
import type { FolderRepository } from '../database/repositories/folder-repository.ts';
import type { MessageRepository } from '../database/repositories/message-repository.ts';
import { closeImapClient } from '../mail/imap/imap-client-factory.ts';
import { isTransferInterruption, mapMailError } from '../mail/mail-error-mapper.ts';
import type { AttachmentRecord, MessageRecord } from '../models/message-record.ts';
import { AppError } from '../utils/app-error.ts';
import { ResumableStream } from '../utils/resumable-stream.ts';
import type { SyncCoordinator } from './sync-coordinator.ts';

interface AttachmentServiceDependencies {
  messages: MessageRepository;
  folders: FolderRepository;
  coordinator: SyncCoordinator;
}

export interface AttachmentDownload {
  attachment: AttachmentRecord;
  content: Readable;
}

/** 附件与原始邮件的下载。小文件复用现有连接一次读完，大文件独占连接边下边传，断线后自动续传 */
export class AttachmentService {
  readonly #messages: MessageRepository;
  readonly #folders: FolderRepository;
  readonly #coordinator: SyncCoordinator;

  constructor(dependencies: AttachmentServiceDependencies) {
    this.#messages = dependencies.messages;
    this.#folders = dependencies.folders;
    this.#coordinator = dependencies.coordinator;
  }

  async openAttachment(messageId: number, attachmentId: number): Promise<AttachmentDownload> {
    const message = this.#requireMessage(messageId);
    const attachment = this.#messages.findAttachment(messageId, attachmentId);
    if (!attachment) {
      throw new AppError('ATTACHMENT_NOT_FOUND');
    }
    return { attachment, content: await this.#openPart(message, attachment.part, attachment.sizeBytes) };
  }

  /** 供“查看原文”与导出 .eml 使用 */
  async openSource(messageId: number): Promise<{ message: MessageRecord; content: Readable }> {
    const message = this.#requireMessage(messageId);
    return { message, content: await this.#openPart(message, undefined, message.sizeBytes) };
  }

  #openPart(message: MessageRecord, part: string | undefined, sizeBytes: number): Promise<Readable> {
    return sizeBytes <= MAIL_POLICY.attachment.dedicatedConnectionBytes
      ? this.#readFully(message, part)
      : this.#openStream(message.id, part);
  }

  async #readFully(message: MessageRecord, part: string | undefined): Promise<Readable> {
    const content = await this.#coordinator.runInteractive(message.accountId, async (client) => {
      const lock = await client.getMailboxLock(this.#requireFolderPath(message));
      try {
        return await buffer(await this.#download(client, message, part));
      } finally {
        lock.release();
      }
    });
    return Readable.from(content, { objectMode: false });
  }

  #openStream(messageId: number, part: string | undefined): Promise<Readable> {
    return ResumableStream.open({
      // 续传时重新查一次：下载期间邮件可能已被移走，应当明确告知而不是继续重试
      openSource: () => this.#openDedicatedDownload(this.#requireMessage(messageId), part),
      toFailure: mapMailError,
      isResumable: isTransferInterruption,
      maxResumeCount: MAIL_POLICY.attachment.maxResumeCount,
      resumeDelayMs: MAIL_POLICY.attachment.resumeDelayMs,
    });
  }

  async #openDedicatedDownload(message: MessageRecord, part: string | undefined): Promise<Readable> {
    const client = await this.#coordinator.openTransientClient(message.accountId);
    try {
      await client.mailboxOpen(this.#requireFolderPath(message), { readOnly: true });
      const content = await this.#download(client, message, part);
      // 正常结束、用户取消下载、网络中断都会触发 close，连接在任何情况下都能释放
      content.once('close', () => void closeImapClient(client));
      return content;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  async #download(client: ImapFlow, message: MessageRecord, part: string | undefined): Promise<Readable> {
    const { content } = await client.download(String(message.uid), part, {
      uid: true,
      decodeText: false,
      chunkSize: MAIL_POLICY.attachment.chunkBytes,
    });
    if (!content) {
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    return content;
  }

  #requireMessage(messageId: number): MessageRecord {
    const message = this.#messages.findById(messageId);
    if (!message) {
      throw new AppError('MESSAGE_NOT_FOUND');
    }
    return message;
  }

  #requireFolderPath(message: MessageRecord): string {
    const folder = this.#folders.findById(message.folderId);
    if (!folder) {
      throw new AppError('FOLDER_NOT_FOUND');
    }
    return folder.path;
  }
}

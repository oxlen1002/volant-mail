import {
  DeleteMessagesBodySchema,
  ListMessagesQuerySchema,
  MessageViewSchema,
  MoveMessagesBodySchema,
  NumericIdParamsSchema,
  RemoteSearchBodySchema,
  TextIdParamsSchema,
  UpdateFlagsBodySchema,
} from '@volant/shared/contracts';
import { Type } from 'typebox';
import type { ServiceContainer } from '../container.ts';
import { success } from '../middleware/api-response.ts';
import { applyContentHeaders } from '../middleware/content-headers.ts';
import { sanitizeFileName } from '../utils/file-name.ts';
import type { ApiServer } from './api-server.ts';

const AttachmentParamsSchema = Type.Object({
  id: Type.Integer({ minimum: 1 }),
  attachmentId: Type.Integer({ minimum: 1 }),
});
const ContentQuerySchema = Type.Object({ download: Type.Optional(Type.Boolean()) });

export function registerMessageRoutes(app: ApiServer, container: ServiceContainer): void {
  const { attachmentService, folderService, messageService, operationService, searchService } = container;

  app.get('/folders', async (request) => success(request, folderService.list()));

  // ---------- 列表与阅读 ----------

  app.get('/messages', { schema: { querystring: ListMessagesQuerySchema } }, async (request) =>
    success(request, messageService.list(request.query)),
  );

  app.get('/messages/:id', { schema: { params: NumericIdParamsSchema } }, async (request) =>
    success(request, await messageService.getDetail(request.params.id)),
  );

  app.get('/messages/:id/thread', { schema: { params: NumericIdParamsSchema } }, async (request) =>
    success(request, messageService.getThread(request.params.id)),
  );

  app.get(
    '/messages/:id/attachments/:attachmentId/content',
    { schema: { params: AttachmentParamsSchema, querystring: ContentQuerySchema } },
    async (request, reply) => {
      const { attachment, content } = await attachmentService.openAttachment(request.params.id, request.params.attachmentId);
      return applyContentHeaders(reply, {
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        isInlineRequested: !request.query.download,
      }).send(content);
    },
  );

  app.get('/messages/:id/source', { schema: { params: NumericIdParamsSchema } }, async (request, reply) => {
    const { message, content } = await attachmentService.openSource(request.params.id);
    const fileName = sanitizeFileName(`${message.subject.replaceAll('/', '_').slice(0, 80) || '邮件'}.eml`, '邮件.eml');
    return applyContentHeaders(reply, { fileName, contentType: 'message/rfc822', isInlineRequested: false }).send(content);
  });

  // ---------- 与服务器同步 ----------

  app.post('/messages/refresh', { schema: { body: MessageViewSchema } }, async (request) => {
    await messageService.refresh(request.body);
    return success(request);
  });

  app.post('/messages/load-older', { schema: { body: MessageViewSchema } }, async (request) => {
    await messageService.loadOlder(request.body);
    return success(request);
  });

  app.post('/messages/remote-search', { schema: { body: RemoteSearchBodySchema } }, async (request) =>
    success(request, await searchService.searchRemotely(request.body)),
  );

  // ---------- 操作 ----------

  app.post('/messages/flags', { schema: { body: UpdateFlagsBodySchema } }, async (request) => {
    messageService.updateFlags(request.body);
    return success(request);
  });

  app.post('/messages/mark-all-read', { schema: { body: MessageViewSchema } }, async (request) => {
    messageService.markAllRead(request.body);
    return success(request);
  });

  app.post('/messages/move', { schema: { body: MoveMessagesBodySchema } }, async (request) =>
    success(request, await messageService.move(request.body)),
  );

  app.post('/messages/delete', { schema: { body: DeleteMessagesBodySchema } }, async (request) =>
    success(request, messageService.deletePermanently(request.body.messageIds)),
  );

  app.delete('/operations/:id', { schema: { params: TextIdParamsSchema } }, async (request) => {
    operationService.undo(request.params.id);
    return success(request);
  });
}

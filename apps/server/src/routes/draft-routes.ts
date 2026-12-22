import { createReadStream } from 'node:fs';
import {
  CreateDraftBodySchema,
  DraftAttachmentParamsSchema,
  TextIdParamsSchema,
  UpdateDraftBodySchema,
  UploadAttachmentQuerySchema,
} from '@volant/shared/contracts';
import { LIMITS } from '@volant/shared/limits';
import type { ServiceContainer } from '../container.ts';
import { success } from '../middleware/api-response.ts';
import { applyContentHeaders } from '../middleware/content-headers.ts';
import { AppError } from '../utils/app-error.ts';
import type { ApiServer } from './api-server.ts';

/** JSON 转义会让含大量引号的 HTML 膨胀，按最坏情况留出余量 */
const DRAFT_BODY_LIMIT = LIMITS.bodyLength * 2;

export function registerDraftRoutes(app: ApiServer, { deliveryService, draftService }: ServiceContainer): void {
  app.get('/drafts', async (request) => success(request, draftService.list()));

  app.post('/drafts', { schema: { body: CreateDraftBodySchema } }, async (request, reply) => {
    const draft = await draftService.create(request.body);
    return reply.status(201).send(success(request, draft));
  });

  app.get('/drafts/:id', { schema: { params: TextIdParamsSchema } }, async (request) =>
    success(request, draftService.get(request.params.id)),
  );

  app.patch(
    '/drafts/:id',
    { schema: { params: TextIdParamsSchema, body: UpdateDraftBodySchema }, bodyLimit: DRAFT_BODY_LIMIT },
    async (request) => success(request, draftService.update(request.params.id, request.body)),
  );

  app.delete('/drafts/:id', { schema: { params: TextIdParamsSchema } }, async (request) => {
    await draftService.remove(request.params.id);
    return success(request);
  });

  app.post('/drafts/:id/send', { schema: { params: TextIdParamsSchema } }, async (request) =>
    success(request, deliveryService.queue(request.params.id)),
  );

  app.post('/drafts/:id/cancel-send', { schema: { params: TextIdParamsSchema } }, async (request) =>
    success(request, deliveryService.cancel(request.params.id)),
  );

  // ---------- 附件 ----------

  app.post(
    '/drafts/:id/attachments',
    { schema: { params: TextIdParamsSchema, querystring: UploadAttachmentQuerySchema } },
    async (request, reply) => {
      const upload = await request.file();
      if (!upload) {
        throw new AppError('VALIDATION_FAILED', { detail: '请求中没有文件' });
      }
      const attachment = await draftService.addAttachment(request.params.id, {
        fileName: upload.filename,
        contentType: upload.mimetype,
        isInline: request.query.inline ?? false,
        content: upload.file,
      });
      return reply.status(201).send(success(request, attachment));
    },
  );

  app.get(
    '/drafts/:id/attachments/:attachmentId/content',
    { schema: { params: DraftAttachmentParamsSchema } },
    async (request, reply) => {
      const { attachment, filePath } = draftService.locateAttachment(request.params.id, request.params.attachmentId);
      return applyContentHeaders(reply, {
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        isInlineRequested: true,
      }).send(createReadStream(filePath));
    },
  );

  app.delete('/drafts/:id/attachments/:attachmentId', { schema: { params: DraftAttachmentParamsSchema } }, async (request) => {
    await draftService.removeAttachment(request.params.id, request.params.attachmentId);
    return success(request);
  });
}

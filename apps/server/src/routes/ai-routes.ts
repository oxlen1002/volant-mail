import {
  AiServiceParamsSchema,
  NumericIdParamsSchema,
  SaveAiConnectionBodySchema,
  SummarizeMessageBodySchema,
  type SummaryEvent,
  TranslateMessageBodySchema,
  type TranslationEvent,
} from '@volant/shared/contracts';
import type { ServiceContainer } from '../container.ts';
import { success } from '../middleware/api-response.ts';
import { createClientSignal } from '../middleware/client-signal.ts';
import { streamEventLines } from '../middleware/event-line-stream.ts';
import type { ApiServer } from './api-server.ts';

export function registerAiRoutes(app: ApiServer, container: ServiceContainer): void {
  const { aiConnectionService, summaryService, translationService } = container;

  // ---------- 服务连接 ----------

  app.get('/ai/settings', async (request) => success(request, aiConnectionService.describe()));

  app.put(
    '/ai/connections/:serviceId',
    { schema: { params: AiServiceParamsSchema, body: SaveAiConnectionBodySchema } },
    async (request, reply) =>
      success(request, await aiConnectionService.save(request.params.serviceId, request.body, createClientSignal(reply))),
  );

  app.delete('/ai/connections/:serviceId', { schema: { params: AiServiceParamsSchema } }, async (request) =>
    success(request, aiConnectionService.remove(request.params.serviceId)),
  );

  app.post('/ai/connections/:serviceId/activate', { schema: { params: AiServiceParamsSchema } }, async (request) =>
    success(request, aiConnectionService.activate(request.params.serviceId)),
  );

  app.get('/ai/connections/:serviceId/models', { schema: { params: AiServiceParamsSchema } }, async (request, reply) =>
    success(request, await aiConnectionService.listModels(request.params.serviceId, createClientSignal(reply))),
  );

  // ---------- 总结与翻译 ----------

  app.post(
    '/messages/:id/summary',
    { schema: { params: NumericIdParamsSchema, body: SummarizeMessageBodySchema } },
    (request, reply) =>
      streamEventLines<SummaryEvent>(request, reply, (outlet) =>
        summaryService.summarize(request.params.id, request.body, outlet),
      ),
  );

  app.post(
    '/messages/:id/translation',
    { schema: { params: NumericIdParamsSchema, body: TranslateMessageBodySchema } },
    (request, reply) =>
      streamEventLines<TranslationEvent>(request, reply, (outlet) =>
        translationService.translate(request.params.id, request.body, outlet),
      ),
  );
}

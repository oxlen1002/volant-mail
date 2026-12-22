import { OpenExternalBodySchema, TrustSenderBodySchema, UpdatePreferencesBodySchema } from '@volant/shared/contracts';
import { Type } from 'typebox';
import type { ServiceContainer } from '../container.ts';
import { success } from '../middleware/api-response.ts';
import type { EventStreamHub } from '../middleware/event-stream-hub.ts';
import type { ApiServer } from './api-server.ts';

const SuggestContactsQuerySchema = Type.Object({ keyword: Type.String({ maxLength: 100 }) });

export function registerSystemRoutes(app: ApiServer, container: ServiceContainer, eventStreamHub: EventStreamHub): void {
  const { contactService, desktopRequests, preferences, systemService } = container;

  app.get('/events', (_request, reply) => {
    eventStreamHub.connect(reply);
  });

  app.get('/system/info', async (request) => success(request, systemService.describe()));

  app.post('/system/open-external', { schema: { body: OpenExternalBodySchema } }, async (request) => {
    await systemService.openExternal(request.body.url);
    return success(request);
  });

  app.delete('/system/body-cache', async (request) => {
    systemService.clearBodyCache();
    return success(request, systemService.describe());
  });

  app.post('/desktop/requests/claim', async (request) => success(request, desktopRequests.claim()));

  app.get('/preferences', async (request) => success(request, preferences.current));

  app.patch('/preferences', { schema: { body: UpdatePreferencesBodySchema } }, async (request) =>
    success(request, preferences.update(request.body)),
  );

  app.get('/contacts/suggest', { schema: { querystring: SuggestContactsQuerySchema } }, async (request) =>
    success(request, contactService.suggest(request.query.keyword)),
  );

  app.post('/trusted-senders', { schema: { body: TrustSenderBodySchema } }, async (request) => {
    contactService.trustSender(request.body.address);
    return success(request);
  });
}

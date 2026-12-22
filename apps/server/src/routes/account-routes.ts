import {
  CreateAccountBodySchema,
  DiscoverProviderBodySchema,
  TextIdParamsSchema,
  UpdateAccountBodySchema,
  UpdateCredentialBodySchema,
} from '@volant/shared/contracts';
import type { ServiceContainer } from '../container.ts';
import { success } from '../middleware/api-response.ts';
import type { ApiServer } from './api-server.ts';

export function registerAccountRoutes(app: ApiServer, { accountService }: ServiceContainer): void {
  app.get('/accounts', async (request) => success(request, accountService.list()));

  app.post('/accounts/discover', { schema: { body: DiscoverProviderBodySchema } }, async (request) =>
    success(request, await accountService.discover(request.body.email)),
  );

  app.post('/accounts', { schema: { body: CreateAccountBodySchema } }, async (request, reply) => {
    const account = await accountService.create(request.body);
    return reply.status(201).send(success(request, account));
  });

  app.patch('/accounts/:id', { schema: { params: TextIdParamsSchema, body: UpdateAccountBodySchema } }, async (request) =>
    success(request, await accountService.update(request.params.id, request.body)),
  );

  app.put(
    '/accounts/:id/credential',
    { schema: { params: TextIdParamsSchema, body: UpdateCredentialBodySchema } },
    async (request) => success(request, await accountService.updatePassword(request.params.id, request.body.password)),
  );

  app.post('/accounts/:id/sync', { schema: { params: TextIdParamsSchema } }, async (request) => {
    accountService.synchronize(request.params.id);
    return success(request);
  });

  app.delete('/accounts/:id', { schema: { params: TextIdParamsSchema } }, async (request) => {
    await accountService.remove(request.params.id);
    return success(request);
  });
}

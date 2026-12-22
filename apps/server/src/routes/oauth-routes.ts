import { StartOAuthBodySchema } from '@volant/shared/contracts';
import { Type } from 'typebox';
import type { ServiceContainer } from '../container.ts';
import { success } from '../middleware/api-response.ts';
import { renderOAuthResultPage } from './oauth-result-page.ts';
import type { ApiServer } from './api-server.ts';

const CallbackQuerySchema = Type.Object({
  state: Type.Optional(Type.String({ maxLength: 256 })),
  code: Type.Optional(Type.String({ maxLength: 8192 })),
  error: Type.Optional(Type.String({ maxLength: 256 })),
  error_description: Type.Optional(Type.String({ maxLength: 4096 })),
});

export function registerOAuthRoutes(app: ApiServer, { oauthService }: ServiceContainer): void {
  app.post('/oauth/microsoft/start', { schema: { body: StartOAuthBodySchema } }, async (request) =>
    success(request, oauthService.start(request.body)),
  );
}

/** 由系统浏览器访问，拿不到会话 Cookie；安全性由一次性的 state 保证 */
export function registerOAuthCallback(app: ApiServer, { oauthService }: ServiceContainer): void {
  app.get('/oauth/callback', { schema: { querystring: CallbackQuerySchema } }, async (request, reply) => {
    const failure = await oauthService.handleCallback(request.query);
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('Referrer-Policy', 'no-referrer')
      .header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
      .send(renderOAuthResultPage(failure));
  });
}

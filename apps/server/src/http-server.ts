import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { type TypeBoxTypeProvider, TypeBoxValidatorCompiler } from '@fastify/type-provider-typebox';
import { LIMITS } from '@volant/shared/limits';
import fastify, { LogController, type FastifyBaseLogger } from 'fastify';
import { APP_ID, APP_VERSION } from './config/app-config.ts';
import type { ServiceContainer } from './container.ts';
import { success } from './middleware/api-response.ts';
import { registerErrorHandler } from './middleware/error-handler.ts';
import type { EventStreamHub } from './middleware/event-stream-hub.ts';
import { registerSessionGuard, requireSession, type SessionGuardOptions } from './middleware/session-guard.ts';
import { registerAccountRoutes } from './routes/account-routes.ts';
import { registerAiRoutes } from './routes/ai-routes.ts';
import type { ApiServer } from './routes/api-server.ts';
import { registerDraftRoutes } from './routes/draft-routes.ts';
import { registerMessageRoutes } from './routes/message-routes.ts';
import { registerOAuthCallback, registerOAuthRoutes } from './routes/oauth-routes.ts';
import { registerSystemRoutes } from './routes/system-routes.ts';
import { AppError } from './utils/app-error.ts';

/**
 * 界面自身的内容安全策略。
 * 邮件正文以 srcdoc 形式嵌入并继承这份策略：图片必须放行外部来源，
 * 是否真正加载由正文内更严格的策略决定；脚本则在任何情况下都只允许本站。
 */
const PAGE_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

interface HttpServerOptions {
  container: ServiceContainer;
  eventStreamHub: EventStreamHub;
  session: SessionGuardOptions;
}

export async function createHttpServer({ container, eventStreamHub, session }: HttpServerOptions): Promise<ApiServer> {
  const { config, logger } = container;
  const httpLogger: FastifyBaseLogger = logger.child({ module: 'http' });
  const app = fastify({
    loggerInstance: httpLogger,
    // 默认的请求日志会记下完整地址，其中可能含有启动令牌与授权码
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: () => randomUUID().slice(0, 8),
    // 事件流会一直保持连接，关闭服务时需要主动断开
    forceCloseConnections: true,
  }).withTypeProvider<TypeBoxTypeProvider>();

  // 只转换地址参数的类型，请求体严格校验；默认编译器会把请求体里的 null 改成空字符串
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  registerErrorHandler(app);
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, { limits: { files: 1, fileSize: LIMITS.attachmentTotalBytes + 1 } });
  registerSessionGuard(app, session);
  registerOAuthCallback(app, container);

  // 再次启动的程序凭版本号判断是否该由自己接手，见 desktop/running-instance.ts
  app.get('/api/health', async (request) => success(request, { application: APP_ID, version: APP_VERSION }));

  await app.register(
    async (scope) => {
      const api = scope.withTypeProvider<TypeBoxTypeProvider>();
      requireSession(api, session);
      registerAccountRoutes(api, container);
      registerOAuthRoutes(api, container);
      registerMessageRoutes(api, container);
      registerDraftRoutes(api, container);
      registerAiRoutes(api, container);
      registerSystemRoutes(api, container, eventStreamHub);
    },
    { prefix: '/api' },
  );

  await registerWebInterface(app, config.webDistDir);
  return app;
}

async function registerWebInterface(app: ApiServer, webDistDir: string): Promise<void> {
  const hasInterface = existsSync(path.join(webDistDir, 'index.html'));
  if (hasInterface) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      cacheControl: false,
      setHeaders: (reply, filePath) => {
        const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
        reply.header('Cache-Control', isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
        reply.header('X-Content-Type-Options', 'nosniff');
        if (filePath.endsWith('.html')) {
          reply.header('Content-Security-Policy', PAGE_SECURITY_POLICY);
          reply.header('Referrer-Policy', 'no-referrer');
        }
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const isPageRequest = request.method === 'GET' && !request.url.startsWith('/api/');
    if (!isPageRequest) {
      throw new AppError('RESOURCE_NOT_FOUND');
    }
    if (!hasInterface) {
      return reply.status(503).type('text/plain; charset=utf-8').send('界面尚未构建，请先运行 npm run build');
    }
    // 前端路由由浏览器端处理，刷新任意页面都返回同一个入口
    return reply.sendFile('index.html');
  });
}

import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../utils/app-error.ts';

const LOOPBACK_HOST_NAMES = new Set(['127.0.0.1', 'localhost']);

export interface SessionGuardOptions {
  /** 写在启动地址里，用来换取会话 Cookie */
  launchToken: string;
  sessionToken: string;
  /** 默认端口被占用时会改用其他端口，启动后才能确定 */
  getListeningPort: () => number;
  /** 开发模式下界面由 Vite 提供，请求的来源是它的端口 */
  webDevServerPort: number | null;
}

function isSameToken(received: string, expected: string): boolean {
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes);
}

/** Cookie 不区分端口。名称里带上端口，同一浏览器里的两个实例（例如正式版与离线体验）才不会互相顶掉会话 */
function getCookieName({ getListeningPort }: SessionGuardOptions): string {
  return `volant_session_${getListeningPort()}`;
}

/**
 * 本机服务的访问控制。监听回环地址并不等于安全：
 * 任何网页都能向 127.0.0.1 发请求，因此同时校验 Host、Origin 与会话 Cookie。
 */
export function registerSessionGuard(app: FastifyInstance, options: SessionGuardOptions): void {
  const isTrustedAuthority = (authority: string | undefined): boolean => {
    const url = URL.parse(`http://${authority ?? ''}`);
    const port = Number(url?.port) || 80;
    return (
      url !== null && LOOPBACK_HOST_NAMES.has(url.hostname) && (port === options.getListeningPort() || port === options.webDevServerPort)
    );
  };

  app.addHook('onRequest', async (request) => {
    // Host 校验用于抵御 DNS 重绑定：攻击者可以让自己的域名解析到 127.0.0.1
    if (!isTrustedAuthority(request.headers.host)) {
      throw new AppError('REQUEST_FORBIDDEN');
    }
    const { origin } = request.headers;
    if (origin !== undefined && !(origin.startsWith('http://') && isTrustedAuthority(origin.slice('http://'.length)))) {
      throw new AppError('REQUEST_FORBIDDEN');
    }
  });

  app.get<{ Querystring: { token?: string } }>('/launch', async (request, reply) => {
    if (!isSameToken(request.query.token ?? '', options.launchToken)) {
      throw new AppError('SESSION_REQUIRED');
    }
    return reply
      .setCookie(getCookieName(options), options.sessionToken, { path: '/', httpOnly: true, sameSite: 'strict' })
      .header('Referrer-Policy', 'no-referrer')
      .redirect('/');
  });
}

/** 仅对注册了此钩子的作用域生效，静态资源与健康检查无需登录 */
export function requireSession(app: FastifyInstance, options: SessionGuardOptions): void {
  app.addHook('onRequest', async (request) => {
    if (!isSameToken(request.cookies[getCookieName(options)] ?? '', options.sessionToken)) {
      throw new AppError('SESSION_REQUIRED');
    }
  });
}

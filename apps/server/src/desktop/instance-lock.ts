import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PRODUCT_NAME } from '@volant/shared/brand';
import { APP_ID } from '../config/app-config.ts';

const ACTIVATE_REQUEST = 'activate\n';
const EXIT_REQUEST = 'exit\n';
/** 对方可能正在启动，也可能正在退出并把排队的邮件发完，因此比退出的最长时间再宽裕一些 */
const HANDOVER_TIMEOUT_MS = 40_000;
const RETRY_DELAY_MS = 100;
/** 尝试连接时对方恰好已经退出 */
const RELEASED_CODES = new Set(['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE']);

export type InstanceLockResult =
  | { isPrimary: true; release: () => Promise<void> }
  /** 已有实例在运行，返回它的入口地址 */
  | { isPrimary: false; launchUrl: string };

/** 其他进程可以向正在运行的实例提出的请求 */
export interface InstanceRequestHandlers {
  /** 交出入口地址。一直不给出结果表示本实例正在退出，后来者会等到锁释放再自行启动 */
  waitForLaunchUrl: () => Promise<string>;
  /** 把手头的操作与邮件发完，然后退出 */
  exit: () => void;
}

function resolveLockPath(dataDir: string): string {
  const profileId = createHash('sha256').update(dataDir.toLowerCase()).digest('hex').slice(0, 16);
  return process.platform === 'win32'
    ? `\\\\.\\pipe\\${APP_ID}-${profileId}`
    : path.join(tmpdir(), `${APP_ID}-${profileId}.sock`);
}

function listen(server: Server, lockPath: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        resolve(false);
      } else {
        reject(error);
      }
    });
    server.listen(lockPath, () => resolve(true));
  });
}

/** 向正在运行的实例提出请求，等到对方断开为止，返回它的答复。没有实例在运行，或对方没有答复就退出时返回 null */
function sendRequest(lockPath: string, request: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const socket = connect(lockPath);
    let reply = '';
    socket.setTimeout(HANDOVER_TIMEOUT_MS, () => socket.destroy(new Error(`已运行的 ${PRODUCT_NAME} 没有响应`)));
    socket.once('connect', () => socket.write(request));
    socket.on('data', (data) => {
      reply += data.toString('utf8');
    });
    socket.once('close', () => resolve(reply.trim() || null));
    socket.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED' && process.platform !== 'win32') {
        // Unix 套接字文件在崩溃后会残留，确认无人监听后清理
        rmSync(lockPath, { force: true });
      }
      if (RELEASED_CODES.has(error.code ?? '')) {
        resolve(null);
      } else {
        reject(error);
      }
    });
  });
}

function answerRequest(socket: Socket, handlers: InstanceRequestHandlers): void {
  socket.on('error', () => undefined);
  // 必须先收到请求再回复：Windows 命名管道默认允许其他用户只读连接，不能主动把入口地址写出去
  socket.once('data', (data) => {
    switch (data.toString('utf8')) {
      case ACTIVATE_REQUEST:
        void handlers.waitForLaunchUrl().then((launchUrl) => socket.end(launchUrl));
        break;
      case EXIT_REQUEST:
        // 不主动断开：运行锁释放时连接随之关闭，对方由此得知已经退出
        handlers.exit();
        break;
      default:
        socket.destroy();
    }
  });
}

/** 仍在等待答复的连接必须主动断开，否则服务关不掉，对方也不知道该由自己接手 */
function closeServer(server: Server, sockets: Iterable<Socket>): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    for (const socket of sockets) {
      socket.destroy();
    }
  });
}

/**
 * 保证同一数据目录只有一个实例，否则两个进程会各自把排队的邮件发送一遍。
 * 以命名管道作为互斥锁：进程退出或崩溃时由系统自动释放，不会留下失效的锁文件。
 */
export async function acquireInstanceLock(dataDir: string, handlers: InstanceRequestHandlers): Promise<InstanceLockResult> {
  const lockPath = resolveLockPath(dataDir);
  const deadline = Date.now() + HANDOVER_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
      answerRequest(socket, handlers);
    });
    if (await listen(server, lockPath)) {
      server.unref();
      return { isPrimary: true, release: () => closeServer(server, sockets) };
    }
    const launchUrl = await sendRequest(lockPath, ACTIVATE_REQUEST);
    if (launchUrl) {
      return { isPrimary: false, launchUrl };
    }
    await delay(RETRY_DELAY_MS);
  }
  throw new Error('无法取得运行锁');
}

/** 请使用同一数据目录的实例退出，并等到它完全退出；没有实例在运行时立即返回 */
export async function stopRunningInstance(dataDir: string): Promise<void> {
  await sendRequest(resolveLockPath(dataDir), EXIT_REQUEST);
}

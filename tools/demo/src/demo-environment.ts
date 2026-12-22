import { rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AiSandbox } from '@volant/ai-sandbox';
import { startMailSandbox, type MailSandbox } from '@volant/mail-sandbox';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { Application, type ApplicationOptions } from '../../../apps/server/src/application.ts';
import { loadAppConfig, type AppConfig } from '../../../apps/server/src/config/app-config.ts';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, type DemoAccount } from './demo-accounts.ts';
import { DEMO_AI_KEY, DEMO_AI_MODEL, startDemoAi } from './demo-ai.ts';
import { drawLandscape, LANDSCAPE_PALETTES } from './landscape-image.ts';
import { createLateArrival, createSampleMails, type SampleMail } from './sample-mails.ts';

const LOOPBACK_HOST = '127.0.0.1';
const LATE_ARRIVAL_DELAY_MS = 45_000;
const AI_CONNECT_TIMEOUT_MS = 15_000;

export interface DemoEnvironment {
  application: Application;
  config: AppConfig;
  sandbox: MailSandbox;
  aiSandbox: AiSandbox;
  stop: () => Promise<void>;
}

/** 充当邮件里远程图片所在的“外网服务器” */
async function startPictureServer(): Promise<{ server: Server; baseUrl: string }> {
  const pictures = {
    '/autumn.png': drawLandscape({ width: 1056, height: 560, seed: 61, palette: LANDSCAPE_PALETTES.autumn }),
    '/night.png': drawLandscape({ width: 1056, height: 520, seed: 74, palette: LANDSCAPE_PALETTES.night }),
  } as Record<string, Buffer>;
  const server = createServer((request, response) => {
    const picture = pictures[(request.url ?? '').split('?')[0] ?? ''];
    response.writeHead(picture ? 200 : 404, { 'Content-Type': 'image/png', 'Cross-Origin-Resource-Policy': 'cross-origin' }).end(picture);
  });
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK_HOST, resolve));
  return { server, baseUrl: `http://${LOOPBACK_HOST}:${(server.address() as AddressInfo).port}` };
}

async function deliver(sandbox: MailSandbox, sample: SampleMail): Promise<void> {
  const account: DemoAccount = DEMO_ACCOUNTS[sample.account];
  const folderPath = account.folderPaths[sample.folder];
  if (!folderPath) {
    throw new Error(`${account.email} 没有 ${sample.folder} 文件夹`);
  }
  const receivedAt = new Date(Date.now() - sample.minutesAgo * 60_000);
  const flags = [
    sample.isRead && '\\Seen',
    sample.isStarred && '\\Flagged',
    sample.isAnswered && '\\Answered',
    sample.folder === 'drafts' && '\\Draft',
  ].filter((flag): flag is string => Boolean(flag));
  const raw = await new MailComposer({ date: receivedAt, ...sample.mail }).compile().build();
  sandbox.mailbox(account.email).addMessage(folderPath, { raw, flags, internaldate: receivedAt });
}

async function connectAccount(application: Application, sandbox: MailSandbox, account: DemoAccount): Promise<void> {
  const { accountService } = application.container;
  const { id } = await accountService.create({
    setupId: `demo-${account.providerId}`,
    email: account.email,
    displayName: account.displayName,
    providerId: account.providerId,
    serverProfileId: null,
    servers: {
      imap: { host: LOOPBACK_HOST, port: sandbox.imapPort, security: 'none' },
      smtp: { host: LOOPBACK_HOST, port: sandbox.smtpPort, security: 'none' },
    },
    loginName: null,
    credential: { kind: 'password', password: DEMO_PASSWORD },
    useProxy: false,
    allowReceiveOnly: false,
  });
  if (account.signatureHtml) {
    await accountService.update(id, { signatureHtml: account.signatureHtml });
  }
}

async function connectAi(application: Application, openAiBaseUrl: string): Promise<void> {
  await application.container.aiConnectionService.save(
    'custom',
    { apiKey: DEMO_AI_KEY, baseUrl: openAiBaseUrl, model: DEMO_AI_MODEL, useProxy: false },
    AbortSignal.timeout(AI_CONNECT_TIMEOUT_MS),
  );
}

/**
 * 在本机搭起完整的离线环境：模拟的收发信服务器与 AI 服务、样例邮件，以及接好账户的应用。
 * 数据目录每次都会清空重建，不要指向正式数据。
 */
export async function startDemoEnvironment({ dataDir, ...applicationOptions }: { dataDir: string } & ApplicationOptions): Promise<DemoEnvironment> {
  const accounts: DemoAccount[] = Object.values(DEMO_ACCOUNTS);
  const sandbox = await startMailSandbox({
    users: accounts.map(({ email, displayName, layout, savesSentCopy }) => ({ email, displayName, layout, savesSentCopy, password: DEMO_PASSWORD })),
  });
  const { server: pictureServer, baseUrl: pictureBaseUrl } = await startPictureServer();
  await Promise.all(createSampleMails({ pictureBaseUrl }).map((sample) => deliver(sandbox, sample)));

  await rm(dataDir, { recursive: true, force: true, maxRetries: 5 });
  const config = loadAppConfig({ ...process.env, VOLANT_DATA_DIR: dataDir, VOLANT_KEY_STORAGE: 'local-file' });
  const application = await Application.create(config, applicationOptions);
  await application.start();
  for (const account of accounts) {
    await connectAccount(application, sandbox, account);
  }
  const aiSandbox = await startDemoAi();
  await connectAi(application, aiSandbox.openAiBaseUrl);
  const lateArrivalTimer = setTimeout(() => void deliver(sandbox, createLateArrival()), LATE_ARRIVAL_DELAY_MS);

  return {
    application,
    config,
    sandbox,
    aiSandbox,
    stop: async () => {
      clearTimeout(lateArrivalTimer);
      await application.shutdown();
      pictureServer.close();
      await aiSandbox.stop();
      await sandbox.stop();
    },
  };
}

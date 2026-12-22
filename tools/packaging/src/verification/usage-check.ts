import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { type AiSandbox, startAiSandbox } from '@volant/ai-sandbox';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type { AccountDto, AiSettingsDto, DraftDto, SummaryEvent } from '@volant/shared/contracts';
import { ApiClient, buildAccountRequest } from '../../../../apps/server/test/support/api-client.ts';
import { check, measureMs } from './check.ts';
import type { ProgramUnderCheck } from './program-under-check.ts';

const SENDER = { email: 'sender@packaging.test', password: 'packaging-mail-code', displayName: '寄件人' };
const RECIPIENT = { email: 'recipient@packaging.test', password: 'packaging-mail-code', displayName: '收件人' };
const AI_KEY = 'packaging-ai-key';
const SUMMARY_TEXT = '# 成品自检\n- 总结功能可用';
const MAIL_SUBJECT = '成品自检';
/** 只查询一个不存在的条目，确认原生模块能加载，不会往系统凭据里写任何内容 */
const KEYRING_PROBE_SCRIPT = `
const { Entry } = require(process.argv[1]);
process.stdout.write(String(new Entry('volant-packaging-check', 'absent').getPassword()));
`;

export async function listAccounts(program: ProgramUnderCheck): Promise<AccountDto[]> {
  const client = new ApiClient();
  await client.signIn(await program.launch());
  return client.request<AccountDto[]>('/api/accounts');
}

/** 把成品完整使用一遍：页面、收信、带附件发信、AI、钥匙串、再次启动与打开窗口 */
class UsageCheck {
  readonly #program: ProgramUnderCheck;
  readonly #mailSandbox: MailSandbox;
  readonly #aiSandbox: AiSandbox;
  readonly #client = new ApiClient();

  constructor(program: ProgramUnderCheck, mailSandbox: MailSandbox, aiSandbox: AiSandbox) {
    this.#program = program;
    this.#mailSandbox = mailSandbox;
    this.#aiSandbox = aiSandbox;
  }

  async run(): Promise<{ laterLaunchMs: number }> {
    await this.#client.signIn(await this.#program.launch());
    await check('界面文件齐全', () => this.#checkInterface());
    await check('接入邮箱并带附件发信', () => this.#checkMail());
    await check('AI 总结', () => this.#checkSummary());
    await check('系统钥匙串模块', () => this.#checkKeyring());
    await check('已在运行时双击，会为同一个服务再打开窗口', async () => {
      assert.equal(new URL(await this.#program.doubleClick()).origin, this.#client.baseUrl);
    });
    const laterLaunchMs = await check('退出后再次启动，数据仍在', () => this.#checkLaterLaunch());
    await check('没有运行时双击，会启动服务并打开窗口', async () => {
      await this.#program.stopService();
      const response = await fetch(await this.#program.doubleClick(), { redirect: 'manual' });
      assert.equal(response.status, 302);
      await this.#program.stopService();
    });
    return { laterLaunchMs };
  }

  async #checkInterface(): Promise<void> {
    const webDir = path.join(await this.#program.findPackageDir('application'), 'web');
    for (const fileName of ['index.html', ...(await readdir(path.join(webDir, 'assets'))).map((name) => `assets/${name}`)]) {
      const response = await this.#client.fetchRaw(fileName === 'index.html' ? '/' : `/${fileName}`);
      assert.equal(response.status, 200, `${fileName} 返回了 ${response.status}`);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(path.join(webDir, fileName)), `${fileName} 的内容不一致`);
    }
  }

  async #checkMail(): Promise<void> {
    const account = await this.#client.request<AccountDto>('/api/accounts', { method: 'POST', body: buildAccountRequest(this.#mailSandbox, SENDER) });
    await this.#client.waitFor(
      async () => (await this.#client.request<AccountDto[]>('/api/accounts')).some(({ status }) => status === 'online'),
      '账户上线',
    );
    await this.#client.request('/api/preferences', { method: 'PATCH', body: { undoSendSeconds: 0 } });

    const { id } = await this.#client.request<DraftDto>('/api/drafts', { method: 'POST', body: { mode: 'new', accountId: account.id, sourceMessageId: null } });
    const attachment = new FormData();
    attachment.append('file', new Blob(['附件内容']), '说明.txt');
    await this.#client.request(`/api/drafts/${id}/attachments?inline=false`, { method: 'POST', body: attachment });
    await this.#client.request(`/api/drafts/${id}`, {
      method: 'PATCH',
      body: { to: [{ name: RECIPIENT.displayName, address: RECIPIENT.email }], subject: MAIL_SUBJECT, bodyHtml: '<p>成品可以正常发信</p>' },
    });
    await this.#client.request(`/api/drafts/${id}/send`, { method: 'POST' });
    await this.#client.waitFor(() => this.#mailSandbox.acceptedMessages.length === 1, '收件服务器收到邮件');
    await this.#client.waitFor(async () => (await this.#client.listSubjects('scope=sent')).includes(MAIL_SUBJECT), '“已发送”里出现副本');
  }

  /** 使用 Claude 接口，它的 SDK 在成品里是单独的一块，最容易在打包时遗漏 */
  async #checkSummary(): Promise<void> {
    await this.#client.request<AiSettingsDto>('/api/ai/connections/claude', {
      method: 'PUT',
      body: { apiKey: AI_KEY, baseUrl: this.#aiSandbox.baseUrl, model: 'claude-opus-5-6', useProxy: false },
    });
    const message = await this.#client.findMessage(MAIL_SUBJECT);
    const response = await this.#client.fetchRaw(`/api/messages/${message.id}/summary`, { method: 'POST', body: { language: 'zh-Hans', isRefresh: false } });
    const events = (await response.text()).trimEnd().split('\n').map((line) => JSON.parse(line) as SummaryEvent);
    assert.equal(events.map((event) => (event.type === 'delta' ? event.text : '')).join(''), SUMMARY_TEXT);
  }

  async #checkKeyring(): Promise<void> {
    const [runtimeDir, applicationDir] = await Promise.all([this.#program.findPackageDir('runtime'), this.#program.findPackageDir('application')]);
    const keyringPath = path.join(applicationDir, 'server', 'keyring.node');
    const { stdout } = await promisify(execFile)(path.join(runtimeDir, 'node.exe'), ['-e', KEYRING_PROBE_SCRIPT, keyringPath], { windowsHide: true });
    assert.equal(stdout, 'null');
  }

  async #checkLaterLaunch(): Promise<number> {
    await this.#program.stopService();
    const laterLaunchMs = await measureMs(() => this.#program.launch());
    assert.equal((await listAccounts(this.#program)).length, 1);
    return laterLaunchMs;
  }
}

export async function checkUsage(program: ProgramUnderCheck): Promise<{ laterLaunchMs: number }> {
  const [mailSandbox, aiSandbox] = await Promise.all([
    startMailSandbox({ users: [SENDER, RECIPIENT] }),
    startAiSandbox({ apiKey: AI_KEY, models: [], respond: () => SUMMARY_TEXT }),
  ]);
  try {
    return await new UsageCheck(program, mailSandbox, aiSandbox).run();
  } finally {
    await program.stopService();
    await Promise.all([mailSandbox.stop(), aiSandbox.stop()]);
  }
}

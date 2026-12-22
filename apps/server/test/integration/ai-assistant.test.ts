import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { type AiSandbox, startAiSandbox } from '@volant/ai-sandbox';
import { type MailSandbox, startMailSandbox } from '@volant/mail-sandbox';
import type {
  AiSettingsDto,
  ApiFailure,
  SaveAiConnectionBody,
  SummarizeMessageBody,
  SummaryEvent,
  SystemInfoDto,
  TranslationEvent,
} from '@volant/shared/contracts';
import { composeRawMail, type MailFixture } from '../support/mail-fixture.ts';
import { connectAccount, startTestApplication, type TestApplication } from '../support/test-application.ts';

const USER = { email: 'lin@sandbox.test', password: 'sandbox-code', displayName: '林舟' };
const SANDBOX_KEY = 'sandbox-ai-key-20261222';

const CONVERSATION: MailFixture[] = [
  { subject: '展览合同', messageId: '<contract-1@sandbox.test>', text: '合同初稿在附件里，请过目。' },
  {
    subject: 'Re: 展览合同',
    messageId: '<contract-2@sandbox.test>',
    inReplyTo: '<contract-1@sandbox.test>',
    references: '<contract-1@sandbox.test>',
    text: '条款改好了，请在周五前确认。\n\n在 2026年12月20日 14:03，周牧 写道：\n> 合同初稿在附件里，请过目。\n> 周牧',
  },
  { subject: '只有图片', html: '<img src="https://pictures.example/1.png">' },
];

const SUMMARY_TEXT = '# 周牧请你周五前确认合同\n- 条款已改好\n> 确认合同 | 12 月 25 日';
const SUMMARIZE: SummarizeMessageBody = { language: 'zh-Hans', isRefresh: false };

describe('AI 总结与翻译', () => {
  let mailSandbox: MailSandbox;
  let aiSandbox: AiSandbox;
  let app: TestApplication;

  before(async () => {
    [mailSandbox, aiSandbox] = await Promise.all([
      startMailSandbox({ users: [USER] }),
      startAiSandbox({ apiKey: SANDBOX_KEY, models: ['demo-chat', 'demo-embedding'], respond: () => 'OK' }),
    ]);
    for (const [index, fixture] of CONVERSATION.entries()) {
      mailSandbox.mailbox(USER.email).addMessage('INBOX', {
        raw: await composeRawMail(fixture),
        internaldate: new Date(Date.now() - (CONVERSATION.length - index) * 60_000),
      });
    }
  });

  after(async () => {
    await Promise.all([mailSandbox.stop(), aiSandbox.stop()]);
  });

  beforeEach(async () => {
    aiSandbox.respond = () => 'OK';
    app = await startTestApplication();
    await connectAccount(app, mailSandbox, USER);
  });

  afterEach(async () => {
    await app.stop();
  });

  function saveConnection(overrides: Partial<SaveAiConnectionBody> = {}): ReturnType<typeof app.call<AiSettingsDto>> {
    return app.call<AiSettingsDto>('/api/ai/connections/custom', {
      method: 'PUT',
      body: { apiKey: SANDBOX_KEY, baseUrl: aiSandbox.openAiBaseUrl, model: null, useProxy: false, ...overrides },
    });
  }

  async function connectAi(): Promise<void> {
    assert.equal((await saveConnection()).code, 'OK');
    aiSandbox.requests.length = 0;
  }

  async function readEvents<TEvent>(url: string, body: unknown): Promise<TEvent[]> {
    const response = await app.fetchRaw(url, { method: 'POST', body });
    assert.equal(response.status, 200, `${url} 返回了 ${response.status}`);
    assert.match(response.headers.get('content-type') ?? '', /application\/x-ndjson/);
    return (await response.text())
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as TEvent);
  }

  async function summarize(subject: string, body = SUMMARIZE): Promise<SummaryEvent[]> {
    const message = await app.findMessage(subject);
    return readEvents<SummaryEvent>(`/api/messages/${message.id}/summary`, body);
  }

  function joinText(events: SummaryEvent[]): string {
    return events.map((event) => (event.type === 'delta' ? event.text : '')).join('');
  }

  describe('连接 AI 服务', () => {
    it('验证通过后保存、启用并自动选好模型', async () => {
      const settings = await saveConnection();
      assert.deepEqual(settings.code === 'OK' && settings.data, {
        activeServiceId: 'custom',
        connections: [{ serviceId: 'custom', baseUrl: aiSandbox.openAiBaseUrl, model: 'demo-chat', useProxy: false, hasKey: true }],
      });
      assert.deepEqual(await app.request('/api/ai/connections/custom/models'), ['demo-chat']);
    });

    it('密钥不会出现在接口、数据库或日志里', async () => {
      const response = await saveConnection();
      assert.ok(!JSON.stringify(response).includes(SANDBOX_KEY));
      await saveConnection({ apiKey: 'wrong-key-000', model: 'demo-chat' });
      for (const fileName of ['mail.db', 'mail.db-wal', path.join('logs', 'volant.log')]) {
        const content = await readFile(path.join(app.dataDir, fileName), 'latin1').catch(() => '');
        assert.ok(!content.includes(SANDBOX_KEY) && !content.includes('wrong-key-000'), `${fileName} 含有明文密钥`);
      }
    });

    it('验证失败时保留原来的配置', async () => {
      await connectAi();
      assert.equal((await saveConnection({ apiKey: 'wrong-key' })).code, 'AI_KEY_REJECTED');
      const settings = await app.request<AiSettingsDto>('/api/ai/settings');
      assert.equal(settings.activeServiceId, 'custom');
      aiSandbox.respond = () => SUMMARY_TEXT;
      assert.equal(joinText(await summarize('展览合同')), SUMMARY_TEXT);
    });

    it('更换模型时沿用已保存的密钥，但不会把密钥发到新的地址', async () => {
      await connectAi();
      const changed = await saveConnection({ apiKey: null, model: 'demo-pro' });
      assert.equal(changed.code === 'OK' && changed.data.connections[0]?.model, 'demo-pro');

      const otherSandbox = await startAiSandbox({ apiKey: SANDBOX_KEY, models: [], respond: () => 'OK' });
      try {
        assert.equal((await saveConnection({ apiKey: null, baseUrl: otherSandbox.openAiBaseUrl, model: 'demo-chat' })).code, 'AI_KEY_REJECTED');
        assert.equal(otherSandbox.requests.length, 0);
      } finally {
        await otherSandbox.stop();
      }
    });

    it('拒绝明文的公网地址，取不到模型时请用户填写', async () => {
      assert.equal((await saveConnection({ baseUrl: 'http://relay.example.com/v1' })).code, 'AI_ENDPOINT_INVALID');
      assert.equal((await saveConnection({ baseUrl: `${aiSandbox.baseUrl}/nowhere` })).code, 'AI_MODEL_REQUIRED');
    });

    it('可以在多个服务之间切换，移除后自动换到另一个', async () => {
      await connectAi();
      const claude = await app.request<AiSettingsDto>('/api/ai/connections/claude', {
        method: 'PUT',
        body: { apiKey: SANDBOX_KEY, baseUrl: aiSandbox.baseUrl, model: 'claude-opus-5-6', useProxy: false },
      });
      assert.equal(claude.activeServiceId, 'claude');
      const switched = await app.request<AiSettingsDto>('/api/ai/connections/custom/activate', { method: 'POST' });
      assert.equal(switched.activeServiceId, 'custom');
      const removed = await app.request<AiSettingsDto>('/api/ai/connections/custom', { method: 'DELETE' });
      assert.deepEqual([removed.activeServiceId, removed.connections.length], ['claude', 1]);
    });
  });

  describe('总结', () => {
    it('还没有连接服务时返回可识别的错误码', async () => {
      const message = await app.findMessage('展览合同');
      const response = await app.fetchRaw(`/api/messages/${message.id}/summary`, { method: 'POST', body: SUMMARIZE });
      assert.equal(response.status, 409);
      assert.equal(((await response.json()) as ApiFailure).code, 'AI_NOT_CONFIGURED');
    });

    it('连同往来一起总结，去掉重复的引用，边生成边返回', async () => {
      await connectAi();
      aiSandbox.respond = () => SUMMARY_TEXT;
      const events = await summarize('Re: 展览合同');
      assert.deepEqual(events[0], { type: 'started', serviceName: '其他服务', model: 'demo-chat', messageCount: 2, isTruncated: false });
      assert.equal(joinText(events), SUMMARY_TEXT);
      assert.ok(events.filter(({ type }) => type === 'delta').length > 3);
      assert.equal(events.at(-1)?.type, 'completed');

      const [request] = aiSandbox.requests;
      assert.match(request?.system ?? '', /Simplified Chinese/);
      assert.equal(request?.prompt.match(/<mail>/g)?.length, 2);
      assert.equal(request?.prompt.match(/合同初稿在附件里/g)?.length, 1, '引用的前文只保留一份');
      assert.match(request?.prompt ?? '', /To: Me\n/);
      assert.ok(!request?.prompt.includes(USER.email));
    });

    it('同一往来共用一份结果，换语言或要求重新生成时才再次请求', async () => {
      await connectAi();
      aiSandbox.respond = () => SUMMARY_TEXT;
      await summarize('Re: 展览合同');
      assert.equal(joinText(await summarize('展览合同')), SUMMARY_TEXT);
      assert.equal(aiSandbox.requests.length, 1);
      await summarize('展览合同', { ...SUMMARIZE, isRefresh: true });
      await summarize('展览合同', { ...SUMMARIZE, language: 'en' });
      assert.equal(aiSandbox.requests.length, 3);
    });

    it('没有文字的邮件不会发起请求', async () => {
      await connectAi();
      const message = await app.findMessage('只有图片');
      assert.equal((await app.call(`/api/messages/${message.id}/summary`, { method: 'POST', body: SUMMARIZE })).code, 'MESSAGE_HAS_NO_TEXT');
      assert.equal(aiSandbox.requests.length, 0);
    });

    it('开始输出之前的失败按普通接口返回，之后的失败作为最后一个事件', async () => {
      await connectAi();
      aiSandbox.respond = () => ({ status: 402, error: { error: { message: 'Insufficient Balance' } } });
      const message = await app.findMessage('展览合同');
      const rejected = await app.fetchRaw(`/api/messages/${message.id}/summary`, { method: 'POST', body: SUMMARIZE });
      assert.equal(rejected.status, 422);
      assert.equal(((await rejected.json()) as ApiFailure).code, 'AI_QUOTA_EXHAUSTED');

      aiSandbox.respond = () => ({ text: '# 写到一半就断开了', isConnectionLost: true });
      const events = await summarize('展览合同');
      assert.equal(events[0]?.type, 'started');
      const lastEvent = events.at(-1);
      assert.equal(lastEvent?.type === 'failed' && lastEvent.failure.code, 'AI_SERVICE_UNREACHABLE');

      aiSandbox.respond = () => SUMMARY_TEXT;
      assert.equal(joinText(await summarize('展览合同')), SUMMARY_TEXT, '不完整的结果不会被保存');
    });

    it('界面取消后，停止向 AI 服务请求', async () => {
      await connectAi();
      aiSandbox.cancelledCount = 0;
      aiSandbox.respond = () => '# 很长的内容'.repeat(20_000);
      const message = await app.findMessage('展览合同');
      const controller = new AbortController();
      const response = await fetch(`${app.baseUrl}/api/messages/${message.id}/summary`, {
        method: 'POST',
        headers: { Cookie: app.sessionCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify(SUMMARIZE),
        signal: controller.signal,
      });
      await response.body?.getReader().read();
      controller.abort();
      await app.waitFor(() => aiSandbox.cancelledCount > 0, '上游请求被取消');
    });
  });

  describe('翻译', () => {
    const SEGMENTS = ['Hello Lin,', 'See you on <x1>Friday</x1>.', 'Hello Lin,', 'Warmly'];
    const TRANSLATIONS: Record<string, string> = {
      'Hello Lin,': '林舟你好：',
      'See you on <x1>Friday</x1>.': '<x1>周五</x1>见。',
      Warmly: '此致',
    };

    function respondWithTranslations({ prompt }: { prompt: string }, skippedText = ''): string {
      return [...prompt.matchAll(/\[\[(\d+)\]\]\n(.+)/g)]
        .filter(([, , text]) => text !== skippedText)
        .map(([, index, text = '']) => `[[${index}]]\n${TRANSLATIONS[text] ?? text}`)
        .join('\n\n');
    }

    async function translate(segments = SEGMENTS): Promise<TranslationEvent[]> {
      const message = await app.findMessage('展览合同');
      return readEvents<TranslationEvent>(`/api/messages/${message.id}/translation`, { language: 'zh-Hans', segments });
    }

    function collectTexts(events: TranslationEvent[]): string[] {
      const texts: string[] = [];
      for (const event of events) {
        if (event.type === 'segment') {
          texts[event.index] = event.text;
        }
      }
      return texts;
    }

    it('按原来的位置返回译文，重复的段落只请求一次', async () => {
      await connectAi();
      aiSandbox.respond = respondWithTranslations;
      const events = await translate();
      assert.deepEqual(collectTexts(events), ['林舟你好：', '<x1>周五</x1>见。', '林舟你好：', '此致']);
      assert.deepEqual(events.at(-1), { type: 'completed', missingCount: 0 });
      assert.equal(aiSandbox.requests[0]?.prompt.match(/Hello Lin,/g)?.length, 1);
      assert.match(aiSandbox.requests[0]?.prompt ?? '', /Subject of the email, for context only: 展览合同/);
    });

    it('译过的段落直接取用，只补译新增的部分', async () => {
      await connectAi();
      aiSandbox.respond = respondWithTranslations;
      await translate(SEGMENTS.slice(0, 1));
      aiSandbox.requests.length = 0;
      assert.deepEqual(collectTexts(await translate()).length, 4);
      assert.ok(!aiSandbox.requests[0]?.prompt.includes('Hello Lin,'));
      aiSandbox.requests.length = 0;
      await translate();
      assert.equal(aiSandbox.requests.length, 0);
    });

    it('漏译的段落会补译一次，仍然缺失时如实告知', async () => {
      await connectAi();
      aiSandbox.respond = (request) => respondWithTranslations(request, 'Warmly');
      const events = await translate();
      assert.equal(aiSandbox.requests.length, 2);
      assert.deepEqual(events.at(-1), { type: 'completed', missingCount: 1 });
    });

    it('完全没有译出内容时视为失败', async () => {
      await connectAi();
      aiSandbox.respond = () => '抱歉，我无法处理。';
      const message = await app.findMessage('展览合同');
      const response = await app.call(`/api/messages/${message.id}/translation`, { method: 'POST', body: { language: 'en', segments: ['你好'] } });
      assert.equal(response.code, 'AI_RESPONSE_EMPTY');
    });
  });

  it('清除正文缓存时一并删除总结与译文', async () => {
    await connectAi();
    aiSandbox.respond = () => SUMMARY_TEXT;
    await summarize('展览合同');
    await app.request<SystemInfoDto>('/api/system/body-cache', { method: 'DELETE' });
    await summarize('展览合同');
    assert.equal(aiSandbox.requests.length, 2);
  });
});

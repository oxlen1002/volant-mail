import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { type AiSandbox, startAiSandbox } from '@volant/ai-sandbox';
import type { AiServiceId } from '@volant/shared/ai';
import type { AiClient } from '../../src/ai/ai-client.ts';
import { AiClientFactory } from '../../src/ai/ai-client-factory.ts';

const SANDBOX_KEY = 'sandbox-key';
const TEXT_REQUEST = { system: '规则', prompt: '正文', maxOutputTokens: 500 };

let sandbox: AiSandbox;
let factory: AiClientFactory;

before(async () => {
  sandbox = await startAiSandbox({ apiKey: SANDBOX_KEY, models: ['glm-5.3-flash', 'embedding-3'], respond: () => '' });
});
after(() => sandbox.stop());

beforeEach(() => {
  sandbox.requests.length = 0;
  sandbox.cancelledCount = 0;
  factory = new AiClientFactory();
});

function openClient(serviceId: AiServiceId, overrides: { apiKey?: string; baseUrl?: string } = {}): AiClient {
  const baseUrl = serviceId === 'claude' ? sandbox.baseUrl : sandbox.openAiBaseUrl;
  return factory.create({ serviceId, baseUrl, apiKey: SANDBOX_KEY, model: 'sandbox-model', proxyUrl: null, ...overrides });
}

async function readText(client: AiClient, signal = new AbortController().signal): Promise<{ text: string; isTruncated: boolean }> {
  let text = '';
  const { isTruncated } = await client.streamText(TEXT_REQUEST, { signal, onText: (delta) => (text += delta) });
  return { text, isTruncated };
}

for (const serviceId of ['deepseek', 'claude'] as const) {
  describe(`AI 客户端（${serviceId}）`, () => {
    it('逐段收到文字，并能识别是否被截断', async () => {
      sandbox.respond = () => '# 周牧请你周五前确认合同';
      assert.deepEqual(await readText(openClient(serviceId)), { text: '# 周牧请你周五前确认合同', isTruncated: false });
      sandbox.respond = () => ({ text: '写到一半', finishReason: 'length' });
      assert.deepEqual(await readText(openClient(serviceId)), { text: '写到一半', isTruncated: true });
    });

    it('列出可用模型', async () => {
      assert.deepEqual(await openClient(serviceId).listModels(new AbortController().signal), ['glm-5.3-flash', 'embedding-3']);
    });

    it('密钥错误时给出明确的错误码，且不回显密钥', async () => {
      await assert.rejects(readText(openClient(serviceId, { apiKey: 'wrong-key' })), (error: { code: string; detail: string }) => {
        assert.equal(error.code, 'AI_KEY_REJECTED');
        assert.ok(!error.detail.includes('wrong-key'));
        return true;
      });
    });

    it('内容审核不通过时不当作正常结果', async () => {
      sandbox.respond = () => ({ text: '', finishReason: 'content_filter' });
      await assert.rejects(readText(openClient(serviceId)), { code: 'AI_CONTENT_REFUSED' });
    });

    it('服务临时出错时自动重试', async () => {
      sandbox.respond = () => (sandbox.requests.length < 2 ? { status: 503, error: { error: { type: 'api_error', message: 'overloaded' } } } : '好了');
      assert.equal((await readText(openClient(serviceId))).text, '好了');
      assert.equal(sandbox.requests.length, 2);
    });

    it('取消后立即停下，并断开与服务的连接', async () => {
      const controller = new AbortController();
      sandbox.respond = () => '很长的内容'.repeat(20_000);
      const reading = openClient(serviceId).streamText(TEXT_REQUEST, {
        signal: controller.signal,
        onText: () => controller.abort(new Error('用户取消')),
      });
      await assert.rejects(reading, { message: '用户取消' });
      while (sandbox.cancelledCount === 0) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    });

    it('服务没有启动时说明连接不上', async () => {
      const client = openClient(serviceId, { baseUrl: 'http://127.0.0.1:9' });
      await assert.rejects(client.listModels(new AbortController().signal), { code: 'AI_SERVICE_UNREACHABLE' });
    });
  });
}

describe('OpenAI 兼容服务的差异', () => {
  it('依次尝试关闭思考的写法，并记住可用的那一种', async () => {
    sandbox.respond = ({ body }) =>
      'thinking' in body ? { status: 400, error: { error: { message: 'thinking cannot be disabled' } } } : '译文';
    const client = openClient('zhipu');
    assert.equal((await readText(client)).text, '译文');
    assert.deepEqual(sandbox.requests.map(({ body }) => [body.thinking, body.reasoning_effort]), [
      [{ type: 'disabled' }, undefined],
      [undefined, 'low'],
    ]);

    sandbox.requests.length = 0;
    await readText(openClient('zhipu'));
    assert.equal(sandbox.requests.length, 1, '第二次不再从头试起');
  });

  it('不接受长度上限的服务，最后以最简单的请求重试', async () => {
    sandbox.respond = ({ body }) => ('max_tokens' in body ? { status: 400, error: { error: { message: 'unknown field' } } } : '可以');
    assert.equal((await readText(openClient('custom'))).text, '可以');
  });

  it('OpenAI 使用新的长度字段', async () => {
    sandbox.respond = () => 'ok';
    await readText(openClient('openai'));
    assert.equal(sandbox.requests[0]?.body.max_completion_tokens, 500);
    assert.equal(sandbox.requests[0]?.body.max_tokens, undefined);
  });

  it('过滤本机模型写在正文里的思考过程', async () => {
    sandbox.respond = () => '<think>用户想要总结，我先看看……</think>\n\n# 概括';
    assert.equal((await readText(openClient('ollama'))).text, '# 概括');
    sandbox.respond = () => '<thanks> 不是思考标签';
    assert.equal((await readText(openClient('ollama'))).text, '<thanks> 不是思考标签');
    sandbox.respond = () => '<th';
    assert.equal((await readText(openClient('ollama'))).text, '<th');
  });

  it('已经输出文字之后断线，不会重试出重复的内容', async () => {
    sandbox.respond = () => ({ text: '前半段内容', isConnectionLost: true });
    await assert.rejects(readText(openClient('custom')), { code: 'AI_SERVICE_UNREACHABLE' });
    assert.equal(sandbox.requests.length, 1);
  });

  it('地址不对时提示检查地址，而不是显示一段网页', async () => {
    const client = openClient('custom', { baseUrl: `${sandbox.baseUrl}/wrong-path` });
    await assert.rejects(client.listModels(new AbortController().signal), { code: 'AI_ENDPOINT_INVALID' });
  });

  it('按错误内容区分欠费、限流、超长、审核与模型下线', async () => {
    const cases = [
      [429, { error: { code: '1113', message: '您的账户已欠费，请充值后重试。' } }, 'AI_QUOTA_EXHAUSTED'],
      [429, { error: { type: 'insufficient_quota', message: 'You exceeded your current quota' } }, 'AI_QUOTA_EXHAUSTED'],
      [402, { error: { message: 'Insufficient Balance' } }, 'AI_QUOTA_EXHAUSTED'],
      [400, { error: { code: 'context_length_exceeded', message: 'maximum context length is 8192 tokens' } }, 'AI_INPUT_TOO_LONG'],
      [400, { error: { code: 'data_inspection_failed', message: 'Input data may contain inappropriate content.' } }, 'AI_CONTENT_REFUSED'],
      [400, [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }], 'AI_KEY_REJECTED'],
      [404, { error: { code: 'model_not_found', message: "model 'old' not found" } }, 'AI_MODEL_UNAVAILABLE'],
      [403, { error: { code: 'unsupported_country_region_territory', message: 'Country not supported' } }, 'AI_ACCESS_DENIED'],
      [403, { code: 30001, message: 'Sorry, your account balance is insufficient' }, 'AI_QUOTA_EXHAUSTED'],
    ] as const;
    for (const [status, error, code] of cases) {
      sandbox.respond = () => ({ status, error });
      await assert.rejects(readText(openClient('custom')), { code }, `${status} ${JSON.stringify(error)}`);
    }
  });
});

describe('Claude 的差异', () => {
  it('以较低的思考深度请求，并启用服务端备用模型', async () => {
    sandbox.respond = () => 'ok';
    await readText(openClient('claude'));
    const [request] = sandbox.requests;
    assert.deepEqual(request?.body.output_config, { effort: 'low' });
    assert.equal(request?.body.fallbacks, 'default');
    assert.match(String(request?.headers['anthropic-beta']), /server-side-fallback-2026-07-01/);
    assert.equal(request?.body.temperature, undefined);
  });

  it('旧模型不支持调节思考深度时，去掉该字段再试', async () => {
    sandbox.respond = ({ body }) =>
      'output_config' in body
        ? { status: 400, error: { type: 'error', error: { type: 'invalid_request_error', message: 'effort is not supported' } } }
        : '可以';
    assert.equal((await readText(openClient('claude'))).text, '可以');
  });
});

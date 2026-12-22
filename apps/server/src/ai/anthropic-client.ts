import type { Anthropic } from '@anthropic-ai/sdk';
import type { ErrorCode } from '@volant/shared/errors';
import { AI_POLICY } from '../config/ai-policy.ts';
import { AppError } from '../utils/app-error.ts';
import type { AiClient, AiEndpoint, AiTextListener, AiTextRequest, AiTextResult } from './ai-client.ts';
import { createUnreachableError, redactSecret } from './ai-error-mapper.ts';
import type { ServiceFetch } from '../network/service-fetch.ts';

/** 被安全策略拒绝时，由服务端自动换用官方指定的备用模型再试一次 */
const REFUSAL_FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as const;

/** SDK 体积较大，只有真正使用 Claude 时才加载，不拖慢启动 */
const loadSdk = () => import('@anthropic-ai/sdk');
type AnthropicSdk = Awaited<ReturnType<typeof loadSdk>>;

/** 官方 SDK 用不同的错误类区分原因，不依赖可能变动的说明文字 */
function classifyApiError(error: unknown, sdk: AnthropicSdk): ErrorCode {
  const rules = [
    { errorType: sdk.AuthenticationError, code: 'AI_KEY_REJECTED' },
    { errorType: sdk.PaymentRequiredError, code: 'AI_QUOTA_EXHAUSTED' },
    { errorType: sdk.PermissionDeniedError, code: 'AI_ACCESS_DENIED' },
    { errorType: sdk.NotFoundError, code: 'AI_MODEL_UNAVAILABLE' },
    { errorType: sdk.ContentTooLargeError, code: 'AI_INPUT_TOO_LONG' },
    { errorType: sdk.RateLimitError, code: 'AI_RATE_LIMITED' },
    { errorType: sdk.BadRequestError, code: 'AI_REQUEST_REJECTED' },
  ] as const;
  return rules.find(({ errorType }) => error instanceof errorType)?.code ?? 'AI_SERVICE_ERROR';
}

export class AnthropicClient implements AiClient {
  readonly #endpoint: AiEndpoint;
  readonly #fetch: ServiceFetch;

  constructor(endpoint: AiEndpoint, serviceFetch: ServiceFetch) {
    this.#endpoint = endpoint;
    this.#fetch = serviceFetch;
  }

  listModels(signal: AbortSignal): Promise<string[]> {
    return this.#run(signal, async (client) => {
      const models: string[] = [];
      for await (const model of client.models.list({ limit: 100 }, { signal })) {
        models.push(model.id);
      }
      return models;
    });
  }

  streamText(request: AiTextRequest, { signal, onText }: AiTextListener): Promise<AiTextResult> {
    return this.#run(signal, async (client, sdk) => {
      try {
        return await this.#streamOnce(client, request, { signal, onText }, true);
      } catch (error) {
        // 较早的模型不支持调节思考深度，去掉这一项再试；参数错误在输出之前就会返回，不会造成重复
        if (error instanceof sdk.BadRequestError) {
          return await this.#streamOnce(client, request, { signal, onText }, false);
        }
        throw error;
      }
    });
  }

  async #streamOnce(
    client: Anthropic,
    { system, prompt, maxOutputTokens }: AiTextRequest,
    { signal, onText }: AiTextListener,
    canAdjustEffort: boolean,
  ): Promise<AiTextResult> {
    const stream = client.beta.messages.stream(
      {
        model: this.#endpoint.model,
        max_tokens: maxOutputTokens,
        betas: [...REFUSAL_FALLBACK.betas],
        fallbacks: REFUSAL_FALLBACK.fallbacks,
        ...(canAdjustEffort ? { output_config: { effort: 'low' } } : {}),
        system,
        messages: [{ role: 'user', content: prompt }],
      },
      { signal },
    );
    stream.on('text', (textDelta) => onText(textDelta));
    const { stop_reason: stopReason } = await stream.finalMessage();
    if (stopReason === 'refusal') {
      throw new AppError('AI_CONTENT_REFUSED');
    }
    if (stopReason === 'model_context_window_exceeded') {
      throw new AppError('AI_INPUT_TOO_LONG');
    }
    return { isTruncated: stopReason === 'max_tokens' };
  }

  async #run<TResult>(signal: AbortSignal, work: (client: Anthropic, sdk: AnthropicSdk) => Promise<TResult>): Promise<TResult> {
    const sdk = await loadSdk();
    const client = new sdk.Anthropic({
      apiKey: this.#endpoint.apiKey,
      // 明确置空，避免误用这台电脑上其他程序留下的登录信息
      authToken: null,
      baseURL: this.#endpoint.baseUrl,
      fetch: this.#fetch,
      timeout: AI_POLICY.request.idleTimeoutMs,
      streamIdleTimeout: AI_POLICY.request.idleTimeoutMs,
      maxRetries: AI_POLICY.request.maxAttempts - 1,
      logLevel: 'off',
    });
    try {
      return await work(client, sdk);
    } catch (error) {
      throw signal.aborted ? signal.reason : this.#toAppError(error, sdk);
    }
  }

  #toAppError(error: unknown, sdk: AnthropicSdk): AppError {
    if (error instanceof AppError) {
      return error;
    }
    if (error instanceof sdk.APIConnectionTimeoutError) {
      return new AppError('AI_RESPONSE_TIMEOUT', { cause: error });
    }
    if (error instanceof sdk.APIConnectionError) {
      return createUnreachableError(this.#endpoint.serviceId, error.cause ?? error);
    }
    const serviceMessage = error instanceof sdk.APIError ? error.apiMessage : null;
    return new AppError(classifyApiError(error, sdk), {
      detail: serviceMessage && redactSecret(serviceMessage, this.#endpoint.apiKey),
      cause: error,
    });
  }
}

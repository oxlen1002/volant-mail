import { AI_POLICY } from '../config/ai-policy.ts';
import { AppError } from '../utils/app-error.ts';
import { calculateBackoff, waitUnlessAborted } from '../utils/async-control.ts';
import type { AiClient, AiEndpoint, AiTextListener, AiTextRequest, AiTextResult } from './ai-client.ts';
import { createReplyError, createUnreachableError, isTransientFailure } from './ai-error-mapper.ts';
import { getAiServiceProfile, type RequestVariant } from './ai-service-profiles.ts';
import { readEventData } from './event-data-reader.ts';
import { IdleTimeout } from './response-timeout.ts';
import type { ServiceFetch } from '../network/service-fetch.ts';
import { ThinkingFilter } from './thinking-filter.ts';

const STREAM_END_MARK = '[DONE]';

interface CompletionChoice {
  delta?: { content?: string | null };
  /** 个别服务忽略 stream 参数，直接返回完整结果 */
  message?: { content?: string | null };
  finish_reason?: string | null;
}

interface CompletionChunk {
  choices?: CompletionChoice[];
  error?: unknown;
}

const REFUSAL_REASONS: ReadonlySet<string> = new Set(['content_filter', 'sensitive']);

/** 记住每个模型实际接受的请求写法，之后不再从头试起。由工厂持有，跨请求共享 */
export type VariantMemory = Map<string, number>;

export class OpenAiCompatibleClient implements AiClient {
  readonly #endpoint: AiEndpoint;
  readonly #fetch: ServiceFetch;
  readonly #variantMemory: VariantMemory;

  constructor(endpoint: AiEndpoint, serviceFetch: ServiceFetch, variantMemory: VariantMemory) {
    this.#endpoint = endpoint;
    this.#fetch = serviceFetch;
    this.#variantMemory = variantMemory;
  }

  async listModels(signal: AbortSignal): Promise<string[]> {
    const response = await this.#send('models', { method: 'GET' }, signal);
    const payload = (await response.json().catch(() => null)) as { data?: Array<{ id?: unknown }> } | null;
    if (!Array.isArray(payload?.data)) {
      throw new AppError('AI_ENDPOINT_INVALID', { message: '没有在这个地址找到 AI 接口，请检查接口地址' });
    }
    return payload.data.map(({ id }) => id).filter((id): id is string => typeof id === 'string');
  }

  async streamText(request: AiTextRequest, { signal, onText }: AiTextListener): Promise<AiTextResult> {
    let hasText = false;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.#streamWithVariants(request, {
          signal,
          onText: (text) => {
            hasText = true;
            onText(text);
          },
        });
      } catch (error) {
        if (hasText || attempt >= AI_POLICY.request.maxAttempts || signal.aborted || !isTransientFailure(error)) {
          throw error;
        }
        await waitUnlessAborted(calculateBackoff(attempt - 1, AI_POLICY.request.retry), signal);
      }
    }
  }

  async #streamWithVariants(request: AiTextRequest, listener: AiTextListener): Promise<AiTextResult> {
    const variants = this.#listVariants(request.maxOutputTokens);
    const memoryKey = `${this.#endpoint.baseUrl} ${this.#endpoint.model}`;
    for (let index = this.#variantMemory.get(memoryKey) ?? 0; ; index += 1) {
      try {
        const result = await this.#streamOnce(request, variants[index] ?? {}, listener);
        this.#variantMemory.set(memoryKey, index);
        return result;
      } catch (error) {
        const isVariantRejected = error instanceof AppError && error.code === 'AI_REQUEST_REJECTED';
        if (!isVariantRejected || index >= variants.length - 1) {
          throw error;
        }
      }
    }
  }

  /** 先带上缩短思考的字段；都不接受时只限制长度；最后连长度上限也不带，由服务自行决定 */
  #listVariants(maxOutputTokens: number): RequestVariant[] {
    const { thinkingVariants, tokenLimitField } = getAiServiceProfile(this.#endpoint.serviceId);
    const tokenLimit = { [tokenLimitField]: maxOutputTokens };
    return [...thinkingVariants.map((variant) => ({ ...tokenLimit, ...variant })), tokenLimit, {}];
  }

  async #streamOnce(request: AiTextRequest, variant: RequestVariant, { signal, onText }: AiTextListener): Promise<AiTextResult> {
    const idleTimeout = new IdleTimeout(AI_POLICY.request.idleTimeoutMs);
    try {
      const response = await this.#send(
        'chat/completions',
        {
          method: 'POST',
          body: JSON.stringify({
            model: this.#endpoint.model,
            stream: true,
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.prompt },
            ],
            ...variant,
          }),
        },
        AbortSignal.any([signal, idleTimeout.signal]),
      );
      return await this.#readCompletion(response, () => idleTimeout.touch(), onText);
    } catch (error) {
      // 中止信号触发后，正在读取的数据流会以各种错误结束，真正的原因在信号里
      throw signal.aborted ? signal.reason : idleTimeout.signal.aborted ? idleTimeout.signal.reason : this.#toAppError(error);
    } finally {
      idleTimeout.dispose();
    }
  }

  async #readCompletion(response: Response, onActivity: () => void, onText: (text: string) => void): Promise<AiTextResult> {
    const filter = new ThinkingFilter(onText);
    let finishReason = '';
    for await (const chunk of this.#readChunks(response, onActivity)) {
      const choice = chunk.choices?.[0];
      const text = choice?.delta?.content ?? choice?.message?.content;
      if (text) {
        filter.push(text);
      }
      finishReason = choice?.finish_reason || finishReason;
    }
    filter.finish();
    if (REFUSAL_REASONS.has(finishReason)) {
      throw new AppError('AI_CONTENT_REFUSED');
    }
    return { isTruncated: finishReason === 'length' };
  }

  async *#readChunks(response: Response, onActivity: () => void): AsyncGenerator<CompletionChunk> {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/html') || !response.body) {
      throw createReplyError({ status: response.status, body: '', apiKey: this.#endpoint.apiKey });
    }
    if (contentType.includes('application/json')) {
      yield this.#parseChunk(await response.text());
      return;
    }
    for await (const eventData of readEventData(response.body, onActivity)) {
      if (eventData === STREAM_END_MARK) {
        return;
      }
      yield this.#parseChunk(eventData);
    }
  }

  #parseChunk(text: string): CompletionChunk {
    let chunk: CompletionChunk;
    try {
      chunk = JSON.parse(text) as CompletionChunk;
    } catch (error) {
      throw new AppError('AI_SERVICE_ERROR', { detail: '返回的数据格式无法识别', cause: error });
    }
    // 开始输出之后才出现的错误只能夹在数据流里返回
    if (chunk.error) {
      throw createReplyError({ status: 502, body: text, apiKey: this.#endpoint.apiKey });
    }
    return chunk;
  }

  async #send(path: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
    const { baseUrl, apiKey } = this.#endpoint;
    let response: Response;
    try {
      response = await this.#fetch(`${baseUrl}/${path}`, {
        ...init,
        signal,
        headers: {
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
      });
    } catch (error) {
      throw signal.aborted ? signal.reason : this.#toAppError(error);
    }
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw createReplyError({ status: response.status, body, apiKey });
    }
    return response;
  }

  #toAppError(error: unknown): AppError {
    return error instanceof AppError ? error : createUnreachableError(this.#endpoint.serviceId, error);
  }
}

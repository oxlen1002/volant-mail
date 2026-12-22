import { getAiService } from '@volant/shared/ai';
import { AI_POLICY } from '../config/ai-policy.ts';
import { createServiceFetch } from '../network/service-fetch.ts';
import type { AiClient, AiEndpoint } from './ai-client.ts';
import { AnthropicClient } from './anthropic-client.ts';
import { OpenAiCompatibleClient, type VariantMemory } from './openai-compatible-client.ts';

export class AiClientFactory {
  readonly #variantMemory: VariantMemory = new Map();

  create(endpoint: AiEndpoint): AiClient {
    const serviceFetch = createServiceFetch({ proxyUrl: endpoint.proxyUrl, connectTimeoutMs: AI_POLICY.request.connectTimeoutMs });
    return getAiService(endpoint.serviceId).protocol === 'anthropic'
      ? new AnthropicClient(endpoint, serviceFetch)
      : new OpenAiCompatibleClient(endpoint, serviceFetch, this.#variantMemory);
  }
}

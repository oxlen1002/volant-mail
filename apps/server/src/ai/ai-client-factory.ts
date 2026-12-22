import { getAiService } from '@volant/shared/ai';
import type { AiClient, AiEndpoint } from './ai-client.ts';
import { AnthropicClient } from './anthropic-client.ts';
import { OpenAiCompatibleClient, type VariantMemory } from './openai-compatible-client.ts';
import { createServiceFetch } from './service-fetch.ts';

export class AiClientFactory {
  readonly #variantMemory: VariantMemory = new Map();

  create(endpoint: AiEndpoint): AiClient {
    const serviceFetch = createServiceFetch(endpoint.proxyUrl);
    return getAiService(endpoint.serviceId).protocol === 'anthropic'
      ? new AnthropicClient(endpoint, serviceFetch)
      : new OpenAiCompatibleClient(endpoint, serviceFetch, this.#variantMemory);
  }
}

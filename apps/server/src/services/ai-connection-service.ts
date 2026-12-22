import { getAiService, normalizeAiBaseUrl, type AiServiceId } from '@volant/shared/ai';
import type { AiSettingsDto, SaveAiConnectionBody } from '@volant/shared/contracts';
import type { AiClient, AiEndpoint } from '../ai/ai-client.ts';
import type { AiClientFactory } from '../ai/ai-client-factory.ts';
import { getAiServiceProfile, recommendModel, selectTextModels } from '../ai/ai-service-profiles.ts';
import { createDeadlineSignal } from '../ai/response-timeout.ts';
import { AI_POLICY } from '../config/ai-policy.ts';
import type { AiConnectionRepository } from '../database/repositories/ai-connection-repository.ts';
import type { AiConnectionRecord } from '../models/ai-record.ts';
import type { CredentialVault } from '../security/credential-vault.ts';
import { AppError } from '../utils/app-error.ts';
import type { CredentialService } from './credential-service.ts';

interface AiConnectionServiceDependencies {
  connections: AiConnectionRepository;
  vault: CredentialVault;
  credentialService: CredentialService;
  clientFactory: AiClientFactory;
}

/** 当前使用的 AI 服务，以及处理内容时需要遵守的限制 */
export interface ActiveAi {
  client: AiClient;
  serviceName: string;
  model: string;
  maxInputLength: number;
  concurrency: number;
  maxOutputTokens: number;
}

/** 与邮箱账户的编号区分开，密文不能互相挪用 */
const toKeyOwner = (serviceId: AiServiceId): string => `ai:${serviceId}`;

export class AiConnectionService {
  readonly #connections: AiConnectionRepository;
  readonly #vault: CredentialVault;
  readonly #credentialService: CredentialService;
  readonly #clientFactory: AiClientFactory;

  constructor(dependencies: AiConnectionServiceDependencies) {
    this.#connections = dependencies.connections;
    this.#vault = dependencies.vault;
    this.#credentialService = dependencies.credentialService;
    this.#clientFactory = dependencies.clientFactory;
  }

  describe(): AiSettingsDto {
    const connections = this.#connections.list();
    return {
      activeServiceId: connections.find(({ isActive }) => isActive)?.serviceId ?? null,
      connections: connections.map(({ serviceId, baseUrl, model, useProxy, hasKey }) => ({
        serviceId,
        baseUrl,
        model,
        useProxy,
        hasKey,
      })),
    };
  }

  /** 先用真实请求确认密钥、额度与模型都可用，再保存并启用；验证失败时不改动已有配置 */
  async save(serviceId: AiServiceId, body: SaveAiConnectionBody, clientSignal: AbortSignal): Promise<AiSettingsDto> {
    const signal = AbortSignal.any([clientSignal, createDeadlineSignal(AI_POLICY.request.verifyTimeoutMs)]);
    const baseUrl = normalizeAiBaseUrl(body.baseUrl);
    if (!baseUrl) {
      throw new AppError('AI_ENDPOINT_INVALID');
    }
    const endpoint: AiEndpoint = {
      serviceId,
      baseUrl,
      apiKey: body.apiKey ?? this.#reuseKey(serviceId, baseUrl),
      model: body.model ?? '',
      proxyUrl: this.#credentialService.resolveProxyUrl(body.useProxy),
    };
    const model = body.model ?? (await this.#chooseModel(endpoint, signal));
    await this.#verify({ ...endpoint, model }, signal);
    const sealedKey = endpoint.apiKey ? this.#vault.seal(toKeyOwner(serviceId), endpoint.apiKey) : null;
    this.#connections.save({ serviceId, baseUrl, model, useProxy: body.useProxy }, sealedKey);
    return this.describe();
  }

  async listModels(serviceId: AiServiceId, signal: AbortSignal): Promise<string[]> {
    const client = this.#clientFactory.create(this.#toEndpoint(this.#requireConnection(serviceId)));
    return selectTextModels(await client.listModels(signal));
  }

  activate(serviceId: AiServiceId): AiSettingsDto {
    this.#requireConnection(serviceId);
    this.#connections.activate(serviceId);
    return this.describe();
  }

  /** 删除密钥与配置；若正在使用，则换到最近配置过的另一个 */
  remove(serviceId: AiServiceId): AiSettingsDto {
    this.#connections.delete(serviceId);
    const [nextConnection] = this.#connections.list();
    if (nextConnection && !this.#connections.findActive()) {
      this.#connections.activate(nextConnection.serviceId);
    }
    return this.describe();
  }

  openActive(): ActiveAi {
    const connection = this.#connections.findActive();
    if (!connection) {
      throw new AppError('AI_NOT_CONFIGURED');
    }
    const { name, protocol } = getAiService(connection.serviceId);
    const { maxInputLength, concurrency } = getAiServiceProfile(connection.serviceId);
    return {
      client: this.#clientFactory.create(this.#toEndpoint(connection)),
      serviceName: name,
      model: connection.model,
      maxInputLength,
      concurrency,
      maxOutputTokens: AI_POLICY.maxOutputTokens[protocol],
    };
  }

  /** 部分自建接口不提供模型列表，此时退回到目录里的默认值，仍然没有就请用户填写 */
  async #chooseModel(endpoint: AiEndpoint, signal: AbortSignal): Promise<string> {
    const { defaultModel, requiresKey } = getAiService(endpoint.serviceId);
    if (requiresKey && !endpoint.apiKey) {
      throw new AppError('AI_KEY_REJECTED', { message: '请填写 API Key' });
    }
    const models = await this.#clientFactory
      .create(endpoint)
      .listModels(signal)
      .catch((error: unknown) => {
        const isListUnsupported = error instanceof AppError && (error.code === 'AI_ENDPOINT_INVALID' || error.code === 'AI_MODEL_UNAVAILABLE');
        if (isListUnsupported) {
          return [];
        }
        throw error;
      });
    const model = recommendModel(endpoint.serviceId, selectTextModels(models)) ?? defaultModel;
    if (!model) {
      throw new AppError('AI_MODEL_REQUIRED');
    }
    return model;
  }

  /** 有的服务不带密钥也能列出模型，只有真正生成一次才能确认密钥与余额有效 */
  async #verify(endpoint: AiEndpoint, signal: AbortSignal): Promise<void> {
    await this.#clientFactory.create(endpoint).streamText(
      { system: 'Reply with OK.', prompt: 'Are you ready?', maxOutputTokens: AI_POLICY.verifyOutputTokens },
      { signal, onText: () => undefined },
    );
  }

  /** 已保存的密钥只能继续用于原来的地址；换了地址必须重新填写，避免密钥被发到别处 */
  #reuseKey(serviceId: AiServiceId, baseUrl: string): string | null {
    const connection = this.#connections.find(serviceId);
    if (!connection?.hasKey) {
      return null;
    }
    if (new URL(connection.baseUrl).origin !== new URL(baseUrl).origin) {
      throw new AppError('AI_KEY_REJECTED', { message: '接口地址变了，请重新填写 API Key' });
    }
    return this.#openKey(serviceId);
  }

  #toEndpoint(connection: AiConnectionRecord): AiEndpoint {
    return {
      serviceId: connection.serviceId,
      baseUrl: connection.baseUrl,
      apiKey: connection.hasKey ? this.#openKey(connection.serviceId) : null,
      model: connection.model,
      proxyUrl: this.#credentialService.resolveProxyUrl(connection.useProxy),
    };
  }

  #openKey(serviceId: AiServiceId): string {
    const sealedKey = this.#connections.findSealedKey(serviceId);
    const apiKey = sealedKey && this.#vault.open<string>(toKeyOwner(serviceId), sealedKey);
    if (!apiKey) {
      throw new AppError('AI_KEY_REJECTED', { message: '本机无法解开已保存的 API Key，请重新填写一次' });
    }
    return apiKey;
  }

  #requireConnection(serviceId: AiServiceId): AiConnectionRecord {
    const connection = this.#connections.find(serviceId);
    if (!connection) {
      throw new AppError('AI_NOT_CONFIGURED');
    }
    return connection;
  }
}

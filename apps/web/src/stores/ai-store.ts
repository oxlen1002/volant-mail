import type { AiServiceId } from '@volant/shared/ai';
import type { AiConnectionDto, AiSettingsDto, SaveAiConnectionBody } from '@volant/shared/contracts';
import { defineStore } from 'pinia';
import { computed, shallowRef } from 'vue';
import { aiApi } from '../api/ai-api.ts';

interface SetupRequest {
  /** 已经选定的服务；为空时先让用户挑一个 */
  serviceId: AiServiceId | null;
  /** 连接成功后接着做的事，也就是用户原本想要的总结或翻译 */
  resume: (() => void) | null;
}

/** AI 服务的连接情况，以及首次使用时的引导 */
export const useAiStore = defineStore('ai', () => {
  const settings = shallowRef<AiSettingsDto>({ activeServiceId: null, connections: [] });
  /** 不为空时显示连接对话框 */
  const setupRequest = shallowRef<SetupRequest | null>(null);

  const connections = computed(() => settings.value.connections);
  const activeConnection = computed(() => findConnection(settings.value.activeServiceId));

  function findConnection(serviceId: AiServiceId | null): AiConnectionDto | null {
    return settings.value.connections.find((connection) => connection.serviceId === serviceId) ?? null;
  }

  async function load(): Promise<void> {
    settings.value = await aiApi.getSettings();
  }

  async function saveConnection(serviceId: AiServiceId, body: SaveAiConnectionBody): Promise<void> {
    settings.value = await aiApi.saveConnection(serviceId, body);
  }

  async function removeConnection(serviceId: AiServiceId): Promise<void> {
    settings.value = await aiApi.removeConnection(serviceId);
  }

  async function activateConnection(serviceId: AiServiceId): Promise<void> {
    settings.value = await aiApi.activateConnection(serviceId);
  }

  function openSetup(request: Partial<SetupRequest> = {}): void {
    setupRequest.value = { serviceId: null, resume: null, ...request };
  }

  function closeSetup(): void {
    setupRequest.value = null;
  }

  function completeSetup(): void {
    const resume = setupRequest.value?.resume;
    closeSetup();
    resume?.();
  }

  /** 已经连接就直接做；还没有则先引导连接，成功后自动继续，不需要用户再点一次 */
  function runWithService(task: () => void): void {
    if (activeConnection.value) {
      task();
    } else {
      openSetup({ resume: task });
    }
  }

  return {
    connections,
    activeConnection,
    setupRequest,
    findConnection,
    load,
    saveConnection,
    removeConnection,
    activateConnection,
    openSetup,
    closeSetup,
    completeSetup,
    runWithService,
  };
});

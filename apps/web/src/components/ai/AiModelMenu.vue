<script setup lang="ts">
import type { AiConnectionDto } from '@volant/shared/contracts';
import { computed, ref, shallowRef } from 'vue';
import { aiApi } from '../../api/ai-api.ts';
import { describeFailure } from '../../api/http-client.ts';
import { useAiStore } from '../../stores/ai-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import BaseSpinner from '../base/BaseSpinner.vue';

/** 更换模型。展开时才去取列表，平时打开设置页不会联系 AI 服务 */
const FILTER_THRESHOLD = 12;

const { connection } = defineProps<{ connection: AiConnectionDto }>();

const ai = useAiStore();
const toasts = useToastStore();

const models = shallowRef<string[]>([]);
const keyword = ref('');
const statusText = ref('');
const isSwitching = ref(false);

const matchedModels = computed(() => {
  const normalizedKeyword = keyword.value.trim().toLowerCase();
  return models.value.filter((model) => model.toLowerCase().includes(normalizedKeyword));
});

async function loadModels(): Promise<void> {
  keyword.value = '';
  statusText.value = models.value.length > 0 ? '' : '正在取得可用的模型…';
  try {
    models.value = await aiApi.listModels(connection.serviceId);
    statusText.value = models.value.length > 0 ? '' : '这个服务没有提供模型列表，请在“修改连接”里手动填写';
  } catch (error) {
    statusText.value = `没有取到列表：${describeFailure(error).message}`;
  }
}

/** 换模型也要先验证能用，失败时仍使用原来的 */
async function switchModel(model: string): Promise<void> {
  if (model === connection.model) {
    return;
  }
  isSwitching.value = true;
  try {
    const { serviceId, baseUrl, useProxy } = connection;
    await ai.saveConnection(serviceId, { apiKey: null, baseUrl, model, useProxy });
    toasts.success(`已换成 ${model}`);
  } catch (error) {
    const { message, detail } = describeFailure(error);
    toasts.danger(`没有换成 ${model}：${message}`, { detail });
  } finally {
    isSwitching.value = false;
  }
}
</script>

<template>
  <BaseMenu label="更换模型" @opened="loadModels">
    <template #trigger="{ toggle, isOpen }">
      <button class="current" type="button" aria-haspopup="menu" :aria-expanded="isOpen" :disabled="isSwitching" @click="toggle">
        <span class="truncate">{{ connection.model }}</span>
        <BaseSpinner v-if="isSwitching" :size="12" />
        <BaseIcon v-else name="caret-down" :size="12" />
      </button>
    </template>
    <!-- 在菜单里打字不应触发“点击后收起” -->
    <input v-if="models.length > FILTER_THRESHOLD" v-model="keyword" class="filter" type="search" placeholder="筛选模型" aria-label="筛选模型" @click.stop />
    <p v-if="statusText" class="status" role="status">{{ statusText }}</p>
    <BaseMenuItem v-for="model in matchedModels" :key="model" :is-checked="model === connection.model" @click="switchModel(model)">{{ model }}</BaseMenuItem>
  </BaseMenu>
</template>

<style scoped>
.current {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 2px 7px;
  border-radius: var(--radius-small);
  color: var(--text-secondary);
  font-size: 13px;
  /* 文字与上方的名称左对齐。用位移而不是负边距，否则会从可用宽度里扣掉 */
  translate: -7px 0;
}

.current:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.filter {
  position: sticky;
  top: 0;
  z-index: 1;
  width: 100%;
  height: 32px;
  margin-bottom: 4px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-raised);
}

.status {
  max-width: 260px;
  padding: 7px 10px;
  color: var(--text-secondary);
  font-size: 13px;
}
</style>

<script setup lang="ts">
import { getAiService } from '@volant/shared/ai';
import type { AiConnectionDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { describeFailure } from '../../api/http-client.ts';
import { AI_SERVICE_LIVERIES } from '../../constants/ai-service-liveries.ts';
import { useAiStore } from '../../stores/ai-store.ts';
import { useConfirmStore } from '../../stores/confirm-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import AiServiceFin from '../brand/AiServiceFin.vue';
import AiModelMenu from './AiModelMenu.vue';

/** 一家已经连接的 AI 服务。正在使用的那一家涂上它自己的颜色 */
const { connection, isActive } = defineProps<{ connection: AiConnectionDto; isActive: boolean }>();

const ai = useAiStore();
const confirmations = useConfirmStore();
const toasts = useToastStore();
const service = computed(() => getAiService(connection.serviceId));

async function activate(): Promise<void> {
  try {
    await ai.activateConnection(connection.serviceId);
  } catch (error) {
    toasts.danger(describeFailure(error).message);
  }
}

async function remove(): Promise<void> {
  const isConfirmed = await confirmations.ask({
    title: `断开 ${service.value.name}？`,
    description: '保存在本机的 API Key 会一并删除，已经生成的总结与译文不受影响。',
    confirmLabel: '断开',
    isDanger: true,
  });
  if (!isConfirmed) {
    return;
  }
  try {
    await ai.removeConnection(connection.serviceId);
  } catch (error) {
    toasts.danger(describeFailure(error).message);
  }
}
</script>

<template>
  <li class="card" :class="{ 'is-active': isActive }" :style="{ '--service-body': AI_SERVICE_LIVERIES[connection.serviceId].body }">
    <AiServiceFin :service-id="connection.serviceId" :width="64" />
    <div class="text">
      <strong>{{ service.name }}</strong>
      <AiModelMenu :connection="connection" />
    </div>
    <span v-if="isActive" class="status">使用中</span>
    <BaseButton v-else size="small" @click="activate">改用这个</BaseButton>
    <BaseMenu label="更多操作" placement="bottom-end">
      <template #trigger="{ toggle, isOpen }">
        <BaseIconButton icon="dots-three" label="更多" :is-active="isOpen" @click="toggle" />
      </template>
      <BaseMenuItem icon="pencil-simple" @click="ai.openSetup({ serviceId: connection.serviceId })">修改连接</BaseMenuItem>
      <BaseMenuItem icon="trash" is-danger @click="remove">断开并删除 Key</BaseMenuItem>
    </BaseMenu>
  </li>
</template>

<style scoped>
.card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 28px;
  padding: 14px 14px 14px 18px;
  overflow: hidden;
  border-radius: var(--radius-large);
  background: var(--surface-paper);
  box-shadow: 0 0 0 1px var(--line-soft);
}

/* 正在使用：左侧露出一段斜切的涂装 */
.card::before {
  position: absolute;
  inset: 0 auto 0 -30px;
  width: 0;
  background: color-mix(in oklab, var(--service-body) 16%, transparent);
  content: '';
  transform: skewX(var(--slant));
  transition: width var(--duration-spring) var(--ease-glide);
}

.is-active::before {
  width: 128px;
}

.fin,
.text {
  position: relative;
}

.text {
  display: grid;
  flex: 1;
  justify-items: start;
  min-width: 0;
}

strong {
  font: 850 17px/1.35 var(--font-display);
}

.status {
  color: var(--success);
  font-size: 13px;
  font-weight: 650;
}
</style>

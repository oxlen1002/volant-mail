<script setup lang="ts">
import { getAiService, type AiServiceId } from '@volant/shared/ai';
import { computed, ref } from 'vue';
import { useAiStore } from '../../stores/ai-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseDialog from '../base/BaseDialog.vue';
import AiServiceFin from '../brand/AiServiceFin.vue';
import AirmailStripe from '../motion/AirmailStripe.vue';
import SmoothHeight from '../motion/SmoothHeight.vue';
import AiConnectionForm from './AiConnectionForm.vue';
import AiServicePicker from './AiServicePicker.vue';

/** 连接 AI 服务：先挑一家，再填 Key。首次点“总结”或“翻译”时自动弹出，连接成功后接着做 */
const ai = useAiStore();
const toasts = useToastStore();

const serviceId = ref<AiServiceId | null>(ai.setupRequest?.serviceId ?? null);
const isConnecting = ref(false);
const service = computed(() => serviceId.value && getAiService(serviceId.value));
const isEditing = computed(() => ai.findConnection(serviceId.value) !== null);

const title = computed(() => {
  if (!service.value) {
    return '连接 AI 服务';
  }
  return isEditing.value ? `修改 ${service.value.name} 的连接` : `连接 ${service.value.name}`;
});

function finish(): void {
  toasts.success(`已连接 ${service.value?.name}，使用 ${ai.activeConnection?.model}`);
  ai.completeSetup();
}
</script>

<template>
  <BaseDialog :title="title" :description="service ? undefined : '用来总结长邮件、翻译外文邮件。选一家你有账号的，或者用本机运行的模型'" :width="720" @close="ai.closeSetup()">
    <!-- 斜纹流动表示正在验证 -->
    <AirmailStripe class="edge" :is-flowing="isConnecting" />
    <SmoothHeight>
      <Transition name="step" mode="out-in">
        <AiServicePicker v-if="!service" class="step" @select="serviceId = $event" />
        <div v-else class="step details">
          <aside>
            <AiServiceFin :key="service.id" class="hero" :service-id="service.id" :width="132" />
            <p>{{ service.note }}</p>
            <BaseButton v-if="!isEditing" size="small" variant="quiet" icon="arrow-left" :disabled="isConnecting" @click="serviceId = null">换一家</BaseButton>
          </aside>
          <AiConnectionForm v-model:is-connecting="isConnecting" :service-id="service.id" @connected="finish" />
        </div>
      </Transition>
    </SmoothHeight>
  </BaseDialog>
</template>

<style scoped>
.edge {
  --stripe-height: 6px;

  margin: -4px -26px 0;
}

/* 给悬停时抬起的机尾和焦点框留出位置，不被裁掉 */
.step {
  padding: 4px;
  margin: -2px -4px;
}

.details {
  display: grid;
  grid-template-columns: 148px minmax(0, 1fr);
  gap: 30px;
}

aside {
  display: grid;
  gap: 10px;
  justify-items: center;
  align-content: start;
  padding-top: 8px;
}

aside p {
  color: var(--text-secondary);
  font-size: 13px;
  text-align: center;
}

.hero {
  animation: fin-land var(--duration-spring) var(--ease-glide) both;
}

@keyframes fin-land {
  from {
    opacity: 0;
    transform: translate(-90px, -34px) rotate(11deg) scale(0.7);
  }
}

.step-enter-active {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-slow) var(--ease-out);
}

.step-leave-active {
  transition: opacity 90ms;
}

.step-enter-from {
  opacity: 0;
  transform: translateX(26px);
}

.step-leave-to {
  opacity: 0;
}

@media (max-width: 620px) {
  .details {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }

  aside {
    grid-template-columns: auto 1fr auto;
    align-items: center;
    padding-top: 0;
  }

  aside p {
    text-align: left;
  }

  .hero {
    width: 64px;
    height: auto;
  }
}
</style>

<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import type { DisplayFailure } from '../../api/http-client.ts';
import BaseButton from '../base/BaseButton.vue';

/** 总结或翻译没有成功：说明原因，并给出能做的下一步 */
const { failure } = defineProps<{ failure: DisplayFailure }>();
const emit = defineEmits<{ retry: [] }>();

const router = useRouter();
/** Key 失效、额度用尽这类问题，重试没有用，需要去设置里处理 */
const isServiceFailure = computed(() => failure.code.startsWith('AI_'));
</script>

<template>
  <div class="ai-failure" role="alert">
    <div class="text">
      <strong>{{ failure.message }}</strong>
      <p v-if="failure.detail">{{ failure.detail }}</p>
    </div>
    <BaseButton size="small" icon="arrows-clockwise" @click="emit('retry')">重试</BaseButton>
    <BaseButton v-if="isServiceFailure" size="small" variant="quiet" icon="gear-six" @click="router.push({ name: 'settings', params: { section: 'ai' } })">AI 设置</BaseButton>
  </div>
</template>

<style scoped>
.ai-failure {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.text {
  flex: 1;
  min-width: 16em;
}

strong {
  color: var(--danger);
  font-size: 14px;
  font-weight: 650;
}

p {
  margin-top: 2px;
  color: var(--text-secondary);
  font: 12.5px/1.6 var(--font-code);
  overflow-wrap: anywhere;
}
</style>

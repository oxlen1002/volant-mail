<script setup lang="ts">
import { useConfirmStore } from '../../stores/confirm-store.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseDialog from '../base/BaseDialog.vue';

const confirmations = useConfirmStore();
</script>

<template>
  <BaseDialog v-if="confirmations.pending" :title="confirmations.pending.title" :width="420" @close="confirmations.settle(false)">
    <p class="description">{{ confirmations.pending.description }}</p>
    <template #actions>
      <!-- 危险操作的初始焦点放在“取消”上，误按回车不会执行 -->
      <BaseButton :autofocus="confirmations.pending.isDanger" @click="confirmations.settle(false)">取消</BaseButton>
      <BaseButton
        :variant="confirmations.pending.isDanger ? 'danger' : 'primary'"
        :autofocus="!confirmations.pending.isDanger"
        @click="confirmations.settle(true)"
      >
        {{ confirmations.pending.confirmLabel }}
      </BaseButton>
    </template>
  </BaseDialog>
</template>

<style scoped>
.description {
  color: var(--text-secondary);
  overflow-wrap: anywhere;
}
</style>

<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import { useConnectionStore } from '../../stores/connection-store.ts';
import BaseIcon from '../base/BaseIcon.vue';

const connection = useConnectionStore();
</script>

<template>
  <p v-if="!connection.isServiceConnected" class="service-banner" role="alert">
    <BaseIcon name="warning" :size="17" />
    <span><strong>后台服务没有响应，</strong>正在重新连接。若一直没有恢复，请再打开一次 {{ PRODUCT_NAME }}，不必关闭这个窗口</span>
  </p>
</template>

<style scoped>
.service-banner {
  position: fixed;
  top: 12px;
  left: 50%;
  z-index: 45;
  display: flex;
  align-items: center;
  gap: 9px;
  width: max-content;
  max-width: calc(100vw - 32px);
  padding: 9px 16px 9px 13px;
  border-radius: 12px;
  background: var(--danger-wash);
  box-shadow: var(--shadow-overlay);
  color: var(--danger);
  font-size: 13px;
  transform: translateX(-50%);
  /* 短暂的中断会自动恢复，过两秒仍未连上才提示 */
  animation: banner-enter var(--duration-normal) 2s var(--ease-out) both;
}

@keyframes banner-enter {
  from {
    opacity: 0;
    transform: translate(-50%, -12px);
  }
}
</style>

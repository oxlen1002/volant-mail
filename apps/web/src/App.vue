<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import { onMounted } from 'vue';
import { onSessionExpired } from './api/http-client.ts';
import AppShell from './components/AppShell.vue';
import BaseButton from './components/base/BaseButton.vue';
import SessionExpiredDialog from './components/overlay/SessionExpiredDialog.vue';
import StatusPage from './components/overlay/StatusPage.vue';
import { useConnectionStore } from './stores/connection-store.ts';

const connection = useConnectionStore();

onSessionExpired(() => (connection.isSessionExpired = true));
onMounted(() => void connection.bootstrap());
</script>

<template>
  <template v-if="connection.isReady">
    <AppShell />
    <SessionExpiredDialog v-if="connection.isSessionExpired" />
  </template>
  <StatusPage v-else-if="connection.isSessionExpired" title="这个窗口已经失效" :description="`请关闭它，再从桌面快捷方式或命令行重新打开 ${PRODUCT_NAME}。`" />
  <StatusPage
    v-else-if="connection.bootstrapFailure"
    title="没能打开信箱"
    :description="connection.bootstrapFailure.message"
    :detail="connection.bootstrapFailure.detail"
  >
    <BaseButton variant="primary" icon="arrows-clockwise" @click="connection.bootstrap()">重试</BaseButton>
  </StatusPage>
</template>

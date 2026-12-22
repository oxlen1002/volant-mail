<script setup lang="ts">
import { computed } from 'vue';
import { useMailboxStore } from '../../stores/mailbox-store.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseSpinner from '../base/BaseSpinner.vue';

const mailbox = useMailboxStore();

const canSearchOnServer = computed(() => mailbox.isSearching && mailbox.nextCursor === null);
const canLoadManually = computed(
  () => !mailbox.isSearching && mailbox.isConditionalView && mailbox.nextCursor === null && mailbox.hasOlderOnServer,
);
const isAtEnd = computed(() => mailbox.nextCursor === null && !mailbox.hasOlderOnServer && mailbox.messages.length > 0);
</script>

<template>
  <div class="footer">
    <template v-if="mailbox.isLoadingMore"><BaseSpinner :size="14" /> 正在取更早的邮件</template>
    <template v-else-if="canSearchOnServer">
      <template v-if="mailbox.remoteSearchStatus === 'searching'"><BaseSpinner :size="14" /> 正在服务器上搜索</template>
      <template v-else-if="mailbox.remoteSearchStatus === 'done'">服务器上的结果已全部列出</template>
      <template v-else>
        <span v-if="mailbox.remoteSearchFailure" class="failure">{{ mailbox.remoteSearchFailure.message }}</span>
        <BaseButton size="small" icon="magnifying-glass" @click="mailbox.searchOnServer()">在服务器上继续搜索</BaseButton>
      </template>
    </template>
    <BaseButton v-else-if="canLoadManually" size="small" @click="mailbox.loadMore({ isManual: true })">查找更早的邮件</BaseButton>
    <span v-else-if="isAtEnd" class="end" aria-hidden="true" />
  </div>
</template>

<style scoped>
.footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 9px;
  height: 72px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.failure {
  color: var(--danger);
}

/* 列表尽头：三道前倾的短斜纹 */
.end {
  width: 42px;
  height: 9px;
  background: repeating-linear-gradient(90deg, var(--line) 0 8px, transparent 8px 17px);
  transform: skewX(-32deg);
}
</style>

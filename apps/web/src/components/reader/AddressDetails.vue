<script setup lang="ts">
import type { MailAddress, MessageDetailDto, MessageSummaryDto } from '@volant/shared/contracts';
import { computed } from 'vue';
import { useAccountStore } from '../../stores/account-store.ts';
import { formatBytes } from '../../utils/byte-format.ts';
import { formatFullTime } from '../../utils/date-format.ts';

const { message, detail } = defineProps<{ message: MessageSummaryDto; detail: MessageDetailDto | null }>();
const emit = defineEmits<{ composeTo: [address: MailAddress] }>();

const accounts = useAccountStore();

const addressRows = computed(() =>
  [
    { label: '发件人', addresses: message.from ? [message.from] : [] },
    { label: '收件人', addresses: message.to },
    { label: '抄送', addresses: detail?.cc ?? [] },
    { label: '密送', addresses: detail?.bcc ?? [] },
    { label: '回复到', addresses: detail?.replyTo ?? [] },
  ].filter(({ addresses }) => addresses.length > 0),
);
</script>

<template>
  <dl class="details">
    <template v-for="row in addressRows" :key="row.label">
      <dt>{{ row.label }}</dt>
      <dd>
        <button v-for="address in row.addresses" :key="address.address" type="button" :title="`写信给 ${address.address}`" @click="emit('composeTo', address)">
          <span v-if="address.name">{{ address.name }}</span>
          <span class="address">{{ address.address }}</span>
        </button>
      </dd>
    </template>
    <dt>时间</dt>
    <dd>{{ formatFullTime(message.receivedAt) }}</dd>
    <dt>大小</dt>
    <dd>{{ formatBytes(message.sizeBytes) }}</dd>
    <dt>收件账户</dt>
    <dd>{{ accounts.accountById.get(message.accountId)?.email }}</dd>
  </dl>
</template>

<style scoped>
.details {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 5px 16px;
  margin: 12px 0 0;
  padding: 13px 16px;
  border-radius: var(--radius-medium);
  background: var(--surface-sunken);
  font-size: 13px;
}

dt {
  color: var(--text-tertiary);
}

dd {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 14px;
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

dd button {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0 6px;
}

dd button:hover {
  color: var(--accent);
}

.address {
  color: var(--text-tertiary);
}

dd button:hover .address {
  color: inherit;
}
</style>

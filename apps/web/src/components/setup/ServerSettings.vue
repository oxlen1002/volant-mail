<script setup lang="ts">
import type { ServerProfile } from '@volant/shared/providers';
import { computed } from 'vue';
import { SECURITY_OPTIONS, type EndpointFields, type ServerFields } from '../../utils/server-endpoint.ts';
import BaseSelect from '../base/BaseSelect.vue';
import BaseTextField from '../base/BaseTextField.vue';

/** 接入与设置页共用的服务器地址表单 */
const servers = defineModel<ServerFields>({ required: true });
const profileId = defineModel<string | null>('profileId', { default: null });
const { profiles = [] } = defineProps<{ profiles?: readonly ServerProfile[]; error?: string | undefined }>();

const profileOptions = computed(() => profiles.map(({ id, label }) => ({ value: id, label })));
const selectedProfile = computed({
  get: () => profileId.value ?? '',
  set: (nextProfileId) => (profileId.value = nextProfileId),
});

const ENDPOINT_ROWS: ReadonlyArray<{ kind: keyof ServerFields; label: string; placeholder: string }> = [
  { kind: 'imap', label: 'IMAP 收信', placeholder: 'imap.example.com' },
  { kind: 'smtp', label: 'SMTP 发信', placeholder: 'smtp.example.com' },
];

function updateEndpoint(kind: keyof ServerFields, changes: Partial<EndpointFields>): void {
  servers.value = { ...servers.value, [kind]: { ...servers.value[kind], ...changes } };
}
</script>

<template>
  <div class="server-settings">
    <label v-if="profileOptions.length > 1" class="profile">
      <span>线路</span>
      <BaseSelect v-model="selectedProfile" label="线路" :options="profileOptions" />
    </label>
    <div v-for="row in ENDPOINT_ROWS" :key="row.kind" class="endpoint">
      <BaseTextField
        :label="row.label"
        :model-value="servers[row.kind].host"
        :placeholder="row.placeholder"
        maxlength="253"
        @update:model-value="updateEndpoint(row.kind, { host: $event })"
      />
      <BaseTextField
        class="port"
        label="端口"
        inputmode="numeric"
        maxlength="5"
        :model-value="servers[row.kind].port"
        @update:model-value="updateEndpoint(row.kind, { port: $event })"
      />
      <BaseSelect
        :model-value="servers[row.kind].security"
        :label="`${row.label}加密方式`"
        :options="SECURITY_OPTIONS"
        @update:model-value="updateEndpoint(row.kind, { security: $event })"
      />
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <slot />
  </div>
</template>

<style scoped>
.server-settings {
  display: grid;
  gap: 14px;
}

.profile {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--text-secondary);
  font-size: 13px;
}

.endpoint {
  display: grid;
  grid-template-columns: 1fr 76px auto;
  align-items: end;
  gap: 8px;
}

.endpoint :deep(select) {
  height: 36px;
  min-width: 132px;
}

.error {
  color: var(--danger);
  font-size: 13px;
}

@media (max-width: 520px) {
  .endpoint {
    grid-template-columns: 1fr 76px;
  }

  .endpoint :deep(.select) {
    grid-column: 1 / -1;
  }
}
</style>

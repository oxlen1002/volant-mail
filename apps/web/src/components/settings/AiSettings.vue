<script setup lang="ts">
import { AI_LANGUAGE_NAMES, AI_LANGUAGES } from '@volant/shared/ai';
import { usePreferenceField } from '../../composables/use-preference-field.ts';
import { useAiStore } from '../../stores/ai-store.ts';
import AiConnectionCard from '../ai/AiConnectionCard.vue';
import AiServicePicker from '../ai/AiServicePicker.vue';
import BaseButton from '../base/BaseButton.vue';
import BaseSelect from '../base/BaseSelect.vue';
import SettingRow from './SettingRow.vue';

const LANGUAGE_OPTIONS = AI_LANGUAGES.map((language) => ({ value: language, label: AI_LANGUAGE_NAMES[language].label }));

const ai = useAiStore();
const aiLanguage = usePreferenceField('aiLanguage');
</script>

<template>
  <section class="ai-settings">
    <template v-if="ai.connections.length > 0">
      <ul>
        <AiConnectionCard v-for="connection in ai.connections" :key="connection.serviceId" :connection="connection" :is-active="connection.serviceId === ai.activeConnection?.serviceId" />
      </ul>
      <BaseButton icon="plus" @click="ai.openSetup()">连接另一家</BaseButton>
    </template>
    <template v-else>
      <p>连接一家 AI 服务，就能一键总结长邮件和往来讨论、翻译外文邮件。选一家你有账号的，或者用本机运行的模型。</p>
      <AiServicePicker @select="ai.openSetup({ serviceId: $event })" />
    </template>

    <div class="rows">
      <SettingRow label="总结和译文的语言" description="翻译时也可以临时换成别的语言">
        <BaseSelect v-model="aiLanguage" label="总结和译文的语言" :options="LANGUAGE_OPTIONS" />
      </SettingRow>
      <SettingRow label="会发送什么" description="只有在你点“总结”或“翻译”时，才会把那封邮件的文字发给所选的服务；总结时还包括收发件人、附件名称，以及同一往来的前后几封。附件内容和图片不会发送" />
    </div>
  </section>
</template>

<style scoped>
.ai-settings {
  display: grid;
  gap: 18px;
  justify-items: start;
  padding-top: 10px;
}

.ai-settings > :not(.button) {
  width: 100%;
}

.ai-settings > p {
  color: var(--text-secondary);
}

ul {
  display: grid;
  gap: 10px;
}

.rows {
  margin-top: 6px;
}
</style>

<script setup lang="ts">
import type { ProviderDefinition } from '@volant/shared/providers';
import { computed } from 'vue';
import { openExternalLink } from '../../utils/external-link.ts';
import { joinWithSpacing } from '../../utils/text-spacing.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseIcon from '../base/BaseIcon.vue';

/** 不同服务商拿到授权码的步骤，以及官方入口 */
const { provider } = defineProps<{ provider: ProviderDefinition; consoleUrl: string | null }>();

const title = computed(() => {
  if (provider.id === 'custom') {
    return '接入自建或其他邮箱';
  }
  if (provider.authMethod === 'oauth2') {
    return '登录步骤';
  }
  return joinWithSpacing('怎样拿到', provider.credentialLabel);
});
</script>

<template>
  <section class="guide">
    <h2>{{ title }}</h2>
    <ol>
      <li v-for="step in provider.credentialSteps" :key="step">{{ step }}</li>
    </ol>
    <p v-if="provider.notice" class="notice"><BaseIcon name="info" :size="16" />{{ provider.notice }}</p>
    <div v-if="consoleUrl || provider.guideUrl" class="links">
      <BaseButton v-if="consoleUrl" size="small" icon="arrow-square-out" @click="openExternalLink(consoleUrl)">{{ provider.consoleLabel }}</BaseButton>
      <BaseButton v-if="provider.guideUrl" size="small" variant="quiet" icon="arrow-square-out" @click="openExternalLink(provider.guideUrl)">官方教程</BaseButton>
    </div>
  </section>
</template>

<style scoped>
.guide {
  display: grid;
  gap: 10px;
}

h2 {
  font: 850 17px/1.4 var(--font-display);
}

ol {
  display: grid;
  gap: 5px;
  color: var(--text-secondary);
  counter-reset: step;
}

li {
  position: relative;
  padding-left: 24px;
  counter-increment: step;
}

li::before {
  position: absolute;
  left: 2px;
  color: var(--accent);
  content: counter(step);
  font: 700 15px/21px var(--font-postal);
}

.notice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  color: var(--text-tertiary);
  font-size: 13px;
}

.notice .icon {
  margin-top: 2px;
}

.links {
  display: flex;
  gap: 8px;
  margin-top: 2px;
}
</style>

<script setup lang="ts">
import type { AccountDto } from '@volant/shared/contracts';
import { extractDomain } from '@volant/shared/providers';
import { computed } from 'vue';
import BaseMenu from '../base/BaseMenu.vue';
import BaseMenuItem from '../base/BaseMenuItem.vue';
import PostmarkedStamp from '../brand/PostmarkedStamp.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';

/** 右上角的邮票代表发件账户，点开可以换一枚；寄出时盖上邮戳 */
const selectedId = defineModel<string>({ required: true });
const { accounts, isStamped } = defineProps<{ accounts: AccountDto[]; isStamped: boolean }>();

const selectedAccount = computed(() => accounts.find(({ id }) => id === selectedId.value) ?? null);
const hasChoice = computed(() => accounts.length > 1);
const postmark = computed(() =>
  isStamped && selectedAccount.value ? { domain: extractDomain(selectedAccount.value.email), timestamp: Date.now(), size: 92 } : null,
);
</script>

<template>
  <PostmarkedStamp v-if="selectedAccount" class="picker" is-animated :postmark="postmark">
    <BaseMenu label="选择发件账户" placement="bottom-end">
      <template #trigger="{ toggle }">
        <button
          v-tooltip="hasChoice ? `从 ${selectedAccount.email} 寄出，点击更换` : `从 ${selectedAccount.email} 寄出`"
          class="stamp-button"
          type="button"
          :aria-label="`发件账户：${selectedAccount.email}`"
          :disabled="!hasChoice"
          @click="toggle"
        >
          <!-- 换发件账户：撕下旧邮票，贴上新的 -->
          <Transition name="stamp" mode="out-in"><ProviderStamp :key="selectedAccount.id" :provider-id="selectedAccount.providerId" :width="56" /></Transition>
        </button>
      </template>
      <BaseMenuItem
        v-for="account in accounts"
        :key="account.id"
        :is-checked="account.id === selectedId"
        @click="selectedId = account.id"
      >
        <template #leading><ProviderStamp :provider-id="account.providerId" :width="17" /></template>
        {{ account.email }}
      </BaseMenuItem>
    </BaseMenu>
  </PostmarkedStamp>
</template>

<style scoped>
.picker {
  --postmark-top: -8px;
  --postmark-right: 6px;

  flex: none;
}

.stamp-button {
  display: block;
  transition: transform var(--duration-spring) var(--ease-spring);
}

.stamp-button:hover:not(:disabled) {
  transform: rotate(-5deg) scale(1.07);
}

.stamp-leave-active {
  transform-origin: 100% 0;
  transition:
    opacity 150ms ease-in,
    transform 150ms ease-in;
}

.stamp-leave-to {
  opacity: 0;
  transform: translate(10px, -16px) rotate(24deg);
}

.stamp-enter-active {
  animation: stamp-stick var(--duration-slow) var(--ease-spring);
}

@keyframes stamp-stick {
  from {
    opacity: 0;
    transform: rotate(-16deg) scale(1.5);
  }
}
</style>

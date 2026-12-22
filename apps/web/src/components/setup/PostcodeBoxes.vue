<script setup lang="ts">
import { computed } from 'vue';

/**
 * 中式信封左上角的六个邮编框。
 * 收信与发信端口合起来恰好六位（例如 993 与 465），用它们当作这个信箱的“邮编”。
 */
const { imapPort, smtpPort } = defineProps<{ imapPort: string; smtpPort: string }>();

const BOX_COUNT = 6;
const digits = computed(() => {
  const postcode = `${imapPort}${smtpPort}`;
  return Array.from({ length: BOX_COUNT }, (_, index) => (postcode.length === BOX_COUNT ? (postcode[index] ?? '') : ''));
});
const description = computed(() => (digits.value[0] ? `收信端口 ${imapPort}，发信端口 ${smtpPort}` : ''));
</script>

<template>
  <span v-tooltip="description" class="postcode" role="img" :aria-label="description || '邮编框，选择服务商后显示端口'">
    <span v-for="(digit, index) in digits" :key="index" class="box">
      <Transition name="digit"><b v-if="digit" :key="digit" :style="{ transitionDelay: `${index * 35}ms` }">{{ digit }}</b></Transition>
    </span>
  </span>
</template>

<style scoped>
.postcode {
  display: inline-flex;
  gap: 6px;
}

.box {
  position: relative;
  display: grid;
  width: 25px;
  height: 29px;
  border: 1.6px solid var(--signal);
  border-radius: 1px;
  place-items: center;
}

b {
  grid-area: 1 / 1;
  color: var(--text-primary);
  font: 600 19px/1 var(--font-postal);
}

.digit-enter-active,
.digit-leave-active {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-spring) var(--ease-spring);
}

.digit-enter-from {
  opacity: 0;
  transform: translateY(-20px);
}

.digit-leave-to {
  opacity: 0;
  transform: translateY(16px);
}
</style>

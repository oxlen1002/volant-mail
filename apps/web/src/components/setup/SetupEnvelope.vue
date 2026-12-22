<script setup lang="ts">
import { PRODUCT_NAME } from '@volant/shared/brand';
import { extractDomain } from '@volant/shared/providers';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { AccountSetup } from '../../composables/use-account-setup.ts';
import { playOnce, useMotion } from '../../composables/use-motion.ts';
import { FULL_STAMP } from '../../constants/stamp-formats.ts';
import BaseIcon from '../base/BaseIcon.vue';
import BaseIconButton from '../base/BaseIconButton.vue';
import BaseSpinner from '../base/BaseSpinner.vue';
import BaseTextField from '../base/BaseTextField.vue';
import PostmarkedStamp from '../brand/PostmarkedStamp.vue';
import ProviderStamp from '../brand/ProviderStamp.vue';
import PostcodeBoxes from './PostcodeBoxes.vue';

/** 中式信封：左上邮编框，右上贴邮票，横线上写邮箱与授权码 */
const { setup } = defineProps<{ setup: AccountSetup }>();
const emit = defineEmits<{ submit: [] }>();

const STAMP_WIDTH = 108;
const FLIGHT_DURATION_MS = 560;

const { isMotionReduced } = useMotion();
const envelope = useTemplateRef<HTMLElement>('envelope');
const stampSlot = useTemplateRef<HTMLElement>('stampSlot');
const fields = useTemplateRef<HTMLElement>('fields');
const isPasswordVisible = ref(false);

const isCompleted = computed(() => setup.phase === 'completed');
const isLocked = computed(() => setup.phase !== 'editing');
/** 各家对授权码的叫法长短不一，标签列按最长的一项对齐 */
const labelWidth = computed(() => `${Math.max(4, setup.isOAuth ? 4 : (setup.provider?.credentialLabel.length ?? 4)) * 13 + 4}px`);
const passwordHint = computed(() => {
  if (isCompleted.value) {
    return '已加密保存在这台电脑上';
  }
  const length = setup.provider?.credentialLength;
  return length ? `通常是 ${length} 位` : '';
});

const postmark = computed(() =>
  setup.createdAccount
    ? { domain: extractDomain(setup.createdAccount.email), timestamp: setup.completedAt, caption: '已接入', size: 104 }
    : null,
);

/** 邮票从整版上撕下来，翻着飞到信封右上角，落下时信封跟着一震 */
async function playArrival(sourceRect: DOMRect | null): Promise<void> {
  await nextTick();
  const slot = stampSlot.value;
  if (!slot || !sourceRect || isMotionReduced.value) {
    return;
  }
  const targetRect = slot.getBoundingClientRect();
  const offsetX = sourceRect.left - targetRect.left;
  const offsetY = sourceRect.top - targetRect.top;
  const scale = sourceRect.width / targetRect.width;
  await playOnce(
    slot,
    [
      { transform: `translate(${offsetX}px, ${offsetY}px) scale(${scale})`, easing: 'cubic-bezier(0.4, 0, 0.6, 0.6)' },
      { transform: `translate(${offsetX * 0.94}px, ${offsetY - 16}px) scale(${scale * 1.06}) rotate(-12deg)`, offset: 0.22, easing: 'cubic-bezier(0.4, 0.2, 0.7, 0.8)' },
      { transform: `translate(${offsetX * 0.34}px, ${offsetY * 0.34 - 58}px) scale(1.24) rotate(9deg)`, offset: 0.66, easing: 'cubic-bezier(0.5, 0, 0.9, 0.7)' },
      { transform: 'rotate(1.5deg)' },
    ],
    { duration: FLIGHT_DURATION_MS },
  );
  await playOnce(envelope.value, { transform: ['none', 'translateY(5px) rotate(-0.5deg)', 'none'] }, { duration: 260, easing: 'ease-out' });
}

/** 停在第一个还没填的输入框，选好邮票就能接着打字 */
async function focusFirstEmptyField(): Promise<void> {
  await nextTick();
  const inputs = [...(fields.value?.querySelectorAll<HTMLInputElement>('input') ?? [])];
  inputs.find(({ value }) => value === '')?.focus({ preventScroll: true });
}

watch(() => setup.providerId, () => (isPasswordVisible.value = false));

defineExpose({ playArrival, focusFirstEmptyField });
</script>

<template>
  <form ref="envelope" class="envelope" novalidate :style="{ '--field-label-width': labelWidth }" @submit.prevent="emit('submit')">
    <header>
      <div class="heading">
        <PostcodeBoxes :imap-port="setup.provider ? setup.servers.imap.port : ''" :smtp-port="setup.provider ? setup.servers.smtp.port : ''" />
        <div class="provider">
          <h2>{{ setup.provider?.name ?? '还没有贴邮票' }}</h2>
          <p>{{ setup.provider?.domainSummary ?? '从左边挑一枚，或者先写邮箱地址' }}</p>
        </div>
      </div>
      <PostmarkedStamp
        class="stamp-corner"
        is-animated
        :postmark="postmark"
        :style="{ width: `${STAMP_WIDTH}px`, height: `${(STAMP_WIDTH * FULL_STAMP.height) / FULL_STAMP.width}px` }"
      >
        <span class="stamp-placeholder" aria-hidden="true">贴邮票处</span>
        <div v-if="setup.providerId" ref="stampSlot" class="stamp-slot">
          <ProviderStamp :key="setup.providerId" :provider-id="setup.providerId" variant="full" :width="STAMP_WIDTH" />
        </div>
      </PostmarkedStamp>
    </header>

    <div ref="fields" class="fields">
      <BaseTextField
        v-model="setup.form.email"
        is-lined
        label="邮箱地址"
        type="email"
        autocomplete="off"
        maxlength="254"
        :placeholder="setup.isOAuth ? '可不填，以登录的账户为准' : 'name@example.com'"
        :readonly="isLocked"
        :error="setup.fieldErrors.email ?? null"
      >
        <template #trailing><BaseSpinner v-if="setup.isDiscovering" :size="14" /></template>
      </BaseTextField>
      <p v-if="setup.suggestedProvider && !isLocked" class="suggestion">
        这个地址看起来属于{{ setup.suggestedProvider.name }}
        <button type="button" @click="setup.selectProvider(setup.suggestedProvider.id)">换成这枚邮票</button>
      </p>

      <div v-if="setup.isOAuth" class="sign-in-note">
        <span>登录方式</span>
        <p>在浏览器里登录 Microsoft，密码不经过 {{ PRODUCT_NAME }}</p>
      </div>
      <BaseTextField
        v-else
        v-model="setup.form.password"
        is-lined
        :label="setup.provider?.credentialLabel ?? '授权码'"
        :type="isPasswordVisible ? 'text' : 'password'"
        autocomplete="new-password"
        maxlength="512"
        :placeholder="passwordHint"
        :readonly="isLocked"
        :error="setup.fieldErrors.password ?? null"
      >
        <template #trailing>
          <BaseIconButton
            v-if="!isCompleted"
            :icon="isPasswordVisible ? 'eye-slash' : 'eye'"
            :label="isPasswordVisible ? '隐藏' : '显示'"
            :size="28"
            :icon-size="16"
            @click="isPasswordVisible = !isPasswordVisible"
          />
        </template>
      </BaseTextField>

      <BaseTextField v-model="setup.form.displayName" is-lined label="显示名称" maxlength="80" placeholder="收件人看到的名字，可不填" :readonly="isLocked" />
    </div>

    <footer v-if="setup.provider">
      <span class="servers truncate">
        {{ setup.servers.imap.host ? `${setup.servers.imap.host} · ${setup.servers.smtp.host}` : '还不知道服务器地址' }}
      </span>
      <button v-if="!isCompleted" type="button" :aria-expanded="setup.isServerPanelOpen" @click="setup.isServerPanelOpen = !setup.isServerPanelOpen">
        服务器设置<BaseIcon name="caret-down" :size="12" :class="{ 'is-flipped': setup.isServerPanelOpen }" />
      </button>
    </footer>
  </form>
</template>

<style scoped>
.envelope {
  display: grid;
  gap: 20px;
  padding: 26px 32px 14px;
}

header {
  display: flex;
  justify-content: space-between;
  gap: 20px;
}

.heading {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

h2 {
  font: 900 29px/1.25 var(--font-display);
}

.provider p {
  margin-top: 2px;
  color: var(--text-secondary);
}

.stamp-corner {
  --stamp-rotation: 1.5deg;
  --postmark-top: 42px;
  --postmark-right: 44px;

  flex: none;
}

.stamp-placeholder {
  position: absolute;
  inset: 6px 4px;
  display: grid;
  place-items: center;
  border: 1.4px dashed color-mix(in srgb, var(--signal) 55%, transparent);
  border-radius: 2px;
  color: color-mix(in srgb, var(--signal) 80%, var(--text-tertiary));
  font-size: 13px;
  letter-spacing: 0.1em;
}

.stamp-slot {
  position: absolute;
  inset: 0;
  filter: drop-shadow(0 1px 1px rgb(11 18 48 / 32%));
  transform: rotate(var(--stamp-rotation));
  transform-origin: 0 0;
}

/* 飞行途中位于整版邮票之上 */
.stamp-corner:not(:has(.imprint)) .stamp-slot {
  z-index: 5;
}

.fields {
  display: grid;
  gap: 8px;
}

.suggestion {
  padding-left: calc(var(--field-label-width) + 12px);
  color: var(--text-secondary);
  font-size: 13px;
}

.suggestion button {
  color: var(--accent);
  font-weight: 600;
}

.suggestion button:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.sign-in-note {
  display: grid;
  grid-template-columns: var(--field-label-width) 1fr;
  align-items: end;
  column-gap: 12px;
  height: 38px;
  padding-bottom: 7px;
  color: var(--text-secondary);
}

.sign-in-note span {
  font-size: 13px;
}

footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 30px;
  color: var(--text-tertiary);
  font-size: 12.5px;
}

footer button {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 6px;
  border-radius: var(--radius-small);
  color: var(--text-secondary);
}

footer button:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}

footer .icon {
  transition: transform var(--duration-normal);
}

.is-flipped {
  transform: rotate(180deg);
}
</style>

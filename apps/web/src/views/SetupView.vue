<script setup lang="ts">
import { PRODUCT_LATIN_NAME, PRODUCT_NAME } from '@volant/shared/brand';
import type { ProviderId } from '@volant/shared/providers';
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import { useRouter } from 'vue-router';
import BaseButton from '../components/base/BaseButton.vue';
import BaseScrollArea from '../components/base/BaseScrollArea.vue';
import BaseSwitch from '../components/base/BaseSwitch.vue';
import BaseTextField from '../components/base/BaseTextField.vue';
import BrandMark from '../components/brand/BrandMark.vue';
import AirmailStripe from '../components/motion/AirmailStripe.vue';
import LiveryCoat from '../components/navigation/LiveryCoat.vue';
import CredentialGuide from '../components/setup/CredentialGuide.vue';
import MicrosoftClientForm from '../components/setup/MicrosoftClientForm.vue';
import ProviderFilterBar, { type CategoryFilter } from '../components/setup/ProviderFilterBar.vue';
import ServerSettings from '../components/setup/ServerSettings.vue';
import SetupCompletion from '../components/setup/SetupCompletion.vue';
import SetupEnvelope from '../components/setup/SetupEnvelope.vue';
import SetupFailure from '../components/setup/SetupFailure.vue';
import SetupProgress from '../components/setup/SetupProgress.vue';
import StampSheet from '../components/setup/StampSheet.vue';
import { useAccountSetup } from '../composables/use-account-setup.ts';
import { useLayout } from '../composables/use-layout.ts';
import { usePreviewedLivery } from '../composables/use-livery.ts';
import { resolveLivery } from '../constants/liveries.ts';
import { useAccountStore } from '../stores/account-store.ts';
import { isValidAddress } from '../utils/mail-address.ts';
import { matchProviders } from '../utils/provider-search.ts';

const SHEET_COLUMNS = { wide: 5, medium: 5, narrow: 3 };

const router = useRouter();
const accounts = useAccountStore();
const setup = useAccountSetup();
const { mode } = useLayout();

const sheet = useTemplateRef('sheet');
const envelope = useTemplateRef('envelope');
const failureNotice = useTemplateRef<HTMLElement>('failureNotice');
const category = ref<CategoryFilter>('all');
const keyword = ref('');
const isEditingClientId = ref(false);

const matchedIds = computed(() => matchProviders(keyword.value, category.value));
/** 宽窗口左右并排；窄窗口先选邮票、再写信封 */
const isSideBySide = computed(() => mode.value === 'wide');
const isSheetVisible = computed(() => isSideBySide.value || (setup.providerId === null && setup.form.email === ''));
const isEnvelopeVisible = computed(() => isSideBySide.value || !isSheetVisible.value);
const needsClientId = computed(() => setup.isOAuth && (!setup.isMicrosoftConfigured || isEditingClientId.value));
/** 失败后仍保留各步骤的结果，一眼就能看出是收信还是发信出了问题 */
const isProgressVisible = computed(() => !setup.isWaitingForBrowser && (setup.phase === 'verifying' || Object.values(setup.steps).includes('failed')));
const submitLabel = computed(() => (setup.isOAuth ? '使用 Microsoft 登录' : '验证并添加'));

// ---------- 涂装 ----------

/** 贴上哪家的邮票，整页就换成哪家的涂装 */
const previewedLivery = usePreviewedLivery();
const livery = computed(() => resolveLivery(setup.providerId));
watch(() => setup.providerId, (providerId) => (previewedLivery.value = providerId), { immediate: true });
onBeforeUnmount(() => (previewedLivery.value = null));

// ---------- 操作 ----------

async function chooseProvider(providerId: ProviderId): Promise<void> {
  const sourceRect = sheet.value?.getStampRect(providerId) ?? null;
  setup.selectProvider(providerId);
  await nextTick();
  void envelope.value?.playArrival(sourceRect);
  void envelope.value?.focusFirstEmptyField();
}

/** 在搜索框里直接回车：输入的是邮箱地址就写到信封上，否则选中唯一匹配的服务商 */
function confirmKeyword(): void {
  const text = keyword.value.trim();
  if (isValidAddress(text)) {
    setup.form.email = text;
    keyword.value = '';
    return;
  }
  const [firstMatch] = matchedIds.value;
  if (firstMatch && text) {
    void chooseProvider(firstMatch);
  }
}

/** 展开服务器设置后，失败原因可能落在屏幕以外 */
watch(
  () => setup.failure,
  async (failure) => {
    if (failure) {
      await nextTick();
      failureNotice.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  },
);

function backToSheet(): void {
  setup.form.email = '';
  setup.clearProvider();
}

function openInbox(): void {
  void router.push({ name: 'mail', params: { scope: 'inbox' } });
}
</script>

<template>
  <div class="setup">
    <LiveryCoat :active="livery" artwork="poster" />
    <BaseScrollArea class="scroll">
      <div class="page">
        <header class="page-header livery-surface">
          <p class="brand"><BrandMark variant="glyph" :size="30" /><strong>{{ PRODUCT_NAME }}</strong><small>{{ PRODUCT_LATIN_NAME }}</small></p>
          <BaseButton v-if="accounts.accounts.length > 0" class="return" variant="quiet" icon="arrow-left" @click="openInbox">返回收件箱</BaseButton>
          <h1>{{ accounts.accounts.length === 0 ? '撕一枚邮票，接入你的邮箱' : '再添一个邮箱' }}</h1>
          <p class="promise">授权码加密后只保存在这台电脑上，邮件由{{ PRODUCT_NAME }}直接向服务商收取，不经过任何中转服务器。</p>
        </header>

        <div class="columns">
          <section v-if="isSheetVisible" class="sheet-column">
            <ProviderFilterBar v-model:category="category" v-model:keyword="keyword" class="livery-surface" @confirm="confirmKeyword" />
            <StampSheet ref="sheet" :selected-id="setup.providerId" :matched-ids="matchedIds" :columns="SHEET_COLUMNS[mode]" @select="chooseProvider" />
          </section>

          <section v-if="isEnvelopeVisible" class="envelope-column">
            <BaseButton v-if="!isSideBySide && !setup.createdAccount" class="back livery-surface" variant="quiet" size="small" icon="arrow-left" @click="backToSheet">换一枚邮票</BaseButton>
            <div class="letter">
              <AirmailStripe class="edge" :is-flowing="setup.phase === 'verifying'" />
              <SetupEnvelope ref="envelope" :setup="setup" @submit="setup.submit()" />

              <Transition name="insert" mode="out-in">
                <SetupCompletion v-if="setup.phase === 'completed' && setup.createdAccount" class="insert" :setup="setup" :account="setup.createdAccount" @open-inbox="openInbox" />
                <div v-else-if="setup.provider" :key="setup.provider.id" class="insert">
                  <ServerSettings
                    v-if="setup.isServerPanelOpen"
                    class="server-panel"
                    :profile-id="setup.serverProfileId"
                    :model-value="setup.servers"
                    :profiles="setup.provider.serverProfiles"
                    :error="setup.fieldErrors.servers"
                    @update:profile-id="$event && setup.selectServerProfile($event)"
                    @update:model-value="setup.editServers($event)"
                  >
                    <BaseTextField v-model="setup.form.loginName" label="登录名" placeholder="与邮箱地址不同时才需要填写" maxlength="254" autocomplete="off" />
                    <label class="proxy">
                      <span>通过代理连接<small v-if="!setup.isProxyConfigured">先到“设置 → 网络”填写代理地址</small></span>
                      <BaseSwitch v-model="setup.form.useProxy" label="通过代理连接" :disabled="!setup.isProxyConfigured" />
                    </label>
                  </ServerSettings>

                  <section v-if="needsClientId" class="client-registration">
                    <h2>先登记一次应用 ID</h2>
                    <p>微软要求每个邮件客户端使用自己登记的应用 ID。登记免费，只需要做一次，之后添加 Outlook 邮箱都能直接登录。</p>
                    <MicrosoftClientForm @saved="isEditingClientId = false" />
                  </section>
                  <template v-else>
                    <SetupProgress v-if="isProgressVisible" :steps="setup.steps" />
                    <p v-else-if="setup.isWaitingForBrowser" class="waiting">
                      请在刚打开的浏览器页面里完成登录。
                      <button type="button" @click="setup.cancelAuthorization()">取消</button>
                    </p>
                    <div v-if="setup.failure" ref="failureNotice" class="failure-notice">
                      <SetupFailure :failure="setup.failure" :is-proxy-configured="setup.isProxyConfigured">
                        <BaseButton v-if="setup.canReceiveOnly" size="small" @click="setup.submit({ allowReceiveOnly: true })">先只收信</BaseButton>
                        <BaseButton v-if="setup.isOAuth" size="small" variant="quiet" @click="isEditingClientId = true">更换应用 ID</BaseButton>
                      </SetupFailure>
                    </div>
                    <div class="submit-row">
                      <BaseButton variant="primary" size="large" :is-loading="setup.phase === 'verifying'" @click="setup.submit()">
                        {{ setup.failure ? '重新验证' : submitLabel }}
                      </BaseButton>
                    </div>
                    <CredentialGuide :provider="setup.provider" :console-url="setup.consoleUrl" />
                  </template>
                </div>
              </Transition>
              <AirmailStripe class="edge" :is-flowing="setup.phase === 'verifying'" />
            </div>
          </section>
        </div>
      </div>
    </BaseScrollArea>
  </div>
</template>

<style scoped>
.setup {
  position: relative;
  height: 100%;
  isolation: isolate;
}

.scroll {
  --scroll-thumb: rgb(255 255 255 / 40%);
  --scroll-thumb-active: rgb(255 255 255 / 64%);

  height: 100%;
}

.page {
  display: grid;
  gap: 30px;
  max-width: 1360px;
  margin: 0 auto;
  padding: 26px 40px 56px;
}

.page-header {
  display: grid;
  grid-template:
    'brand return' 40px
    'title title' auto
    'promise promise' auto
    / minmax(0, 1fr) auto;
  align-items: center;
}

.brand {
  display: flex;
  grid-area: brand;
  align-items: center;
  gap: 11px;
}

.brand strong {
  font: 900 20px/1 var(--font-display);
  letter-spacing: 0.1em;
}

.brand small {
  color: var(--text-tertiary);
  font: 600 10.5px/1 var(--font-postal);
  letter-spacing: 0.2em;
  text-transform: uppercase;
}

h1 {
  grid-area: title;
  margin-top: 22px;
  font: 900 clamp(34px, 4.2vw, 58px)/1.14 var(--font-display);
  letter-spacing: 0.01em;
  text-wrap: balance;
  animation: headline-rise 640ms var(--ease-out) both;
}

.promise {
  grid-area: promise;
  max-width: 46em;
  margin-top: 12px;
  color: var(--text-secondary);
  font-size: 15px;
  animation: headline-rise 640ms 80ms var(--ease-out) both;
}

.return {
  grid-area: return;
  /* 抵消按钮自身的内边距，让文字与信封右缘对齐 */
  margin-right: -14px;
}

@keyframes headline-rise {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
}

.columns {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 44px;
}

.sheet-column {
  display: grid;
  gap: 16px;
  width: min-content;
}

.envelope-column {
  display: grid;
  gap: 12px;
  max-width: 600px;
  animation: headline-rise 700ms 160ms var(--ease-out) both;
}

/* 信封与随信的说明是同一张纸，上下两道航空斜纹。不能裁切溢出：邮票要从整版那边飞进来 */
.letter {
  border-radius: var(--radius-large);
  background: var(--surface-paper);
  box-shadow: 0 26px 70px rgb(0 0 0 / 30%);
}

.edge {
  --stripe-height: 11px;

  border-radius: var(--radius-large) var(--radius-large) 0 0;
}

.edge:last-child {
  border-radius: 0 0 var(--radius-large) var(--radius-large);
}

.insert {
  display: grid;
  gap: 20px;
  padding: 4px 32px 28px;
}

.insert-enter-active {
  transition:
    opacity var(--duration-normal),
    transform var(--duration-slow) var(--ease-out);
}

.insert-leave-active {
  transition: opacity 100ms;
}

.insert-enter-from {
  opacity: 0;
  transform: translateY(18px);
}

.insert-leave-to {
  opacity: 0;
}

.back {
  justify-self: start;
}

.server-panel {
  padding: 16px 18px 18px;
  border-radius: var(--radius-medium);
  background: var(--surface-sunken);
}

.proxy {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.proxy small {
  display: block;
  color: var(--text-tertiary);
  font-size: 12px;
}

.client-registration {
  display: grid;
  gap: 8px;
}

.client-registration h2 {
  font: 850 17px/1.4 var(--font-display);
}

.client-registration > p {
  margin-bottom: 6px;
  color: var(--text-secondary);
}

/* 滚动到失败原因时，连同下方的重试按钮一起露出来 */
.failure-notice {
  scroll-margin-bottom: 90px;
}

.waiting {
  color: var(--text-secondary);
}

.waiting button {
  color: var(--accent);
  font-weight: 600;
}

/* 单列时整版邮票尽量铺满可用宽度：扣除页面边距与 44px 边纸，再按列数均分 */
@media (max-width: 1119px) {
  .page {
    max-width: 784px;
  }

  .columns {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
  }

  .sheet-column,
  .envelope-column {
    width: 100%;
    max-width: none;
  }

  .sheet-column {
    --stamp-basis: calc((100vw - 80px - 44px) / 5);
  }

  .sheet-column :deep(.sheet) {
    margin: 0 auto;
  }
}

@media (max-width: 759px) {
  .page {
    gap: 22px;
    padding: 14px 14px 32px;
  }

  h1 {
    margin-top: 12px;
  }

  .insert {
    padding-inline: 20px;
  }

  .sheet-column {
    --stamp-basis: calc((100vw - 28px - 44px) / 3);
  }
}
</style>

<script setup lang="ts">
import type { AccountDto } from '@volant/shared/contracts';
import { getProvider } from '@volant/shared/providers';
import { computed, ref, watch } from 'vue';
import { accountApi } from '../../api/account-api.ts';
import { describeFailure, type DisplayFailure } from '../../api/http-client.ts';
import { useMicrosoftOAuth } from '../../composables/use-microsoft-oauth.ts';
import { useAccountStore } from '../../stores/account-store.ts';
import { useConfirmStore } from '../../stores/confirm-store.ts';
import { usePreferenceStore } from '../../stores/preference-store.ts';
import { useToastStore } from '../../stores/toast-store.ts';
import { openExternalLink } from '../../utils/external-link.ts';
import { toServerFields, toServerPair } from '../../utils/server-endpoint.ts';
import { joinWithSpacing } from '../../utils/text-spacing.ts';
import BaseButton from '../base/BaseButton.vue';
import BaseSwitch from '../base/BaseSwitch.vue';
import BaseTextField from '../base/BaseTextField.vue';
import ServerSettings from '../setup/ServerSettings.vue';
import SetupFailure from '../setup/SetupFailure.vue';
import SettingRow from './SettingRow.vue';
import SignatureEditor from './SignatureEditor.vue';

const { account } = defineProps<{ account: AccountDto }>();

type Task = 'name' | 'signature' | 'credential' | 'servers' | 'proxy' | 'graph' | 'remove';

const accounts = useAccountStore();
const confirmations = useConfirmStore();
const preferences = usePreferenceStore();
const toasts = useToastStore();
const oauth = useMicrosoftOAuth();

const provider = computed(() => getProvider(account.providerId));
const isOAuth = computed(() => account.authMethod === 'oauth2');
const credentialTitle = computed(() => joinWithSpacing('更换', provider.value.credentialLabel));
const consoleUrl = computed(
  () => provider.value.serverProfiles.find(({ imap }) => imap.host === account.imap.host)?.consoleUrl ?? provider.value.consoleUrl,
);

const displayName = ref(account.displayName);
const password = ref('');
const servers = ref(toServerFields(account));
const isServerPanelOpen = ref(false);
const runningTask = ref<Task | null>(null);
const failure = ref<{ task: Task; info: DisplayFailure } | null>(null);

watch(() => account.displayName, (nextName) => (displayName.value = nextName));

/** 每个操作都相同的外壳：转圈、报错、成功提示 */
async function perform(task: Task, successMessage: string | null, run: () => Promise<unknown>): Promise<void> {
  runningTask.value = task;
  failure.value = null;
  try {
    const result = await run();
    // 返回 null 表示用户中途取消
    if (successMessage && result !== null) {
      toasts.success(successMessage);
    }
  } catch (error) {
    failure.value = { task, info: describeFailure(error) };
  } finally {
    runningTask.value = null;
  }
}

function getFailure(...tasks: Task[]): DisplayFailure | null {
  return failure.value && tasks.includes(failure.value.task) ? failure.value.info : null;
}

function saveDisplayName(): void {
  const nextName = displayName.value.trim();
  if (nextName !== account.displayName) {
    void perform('name', '显示名称已更新', async () => {
      await accounts.update(account.id, { displayName: nextName });
    });
  }
}

function saveSignature(signatureHtml: string): void {
  void perform('signature', '签名已保存', async () => {
    await accounts.update(account.id, { signatureHtml });
  });
}

function saveCredential(): void {
  void perform('credential', joinWithSpacing(provider.value.credentialLabel, '已更新'), async () => {
    await accountApi.updateCredential(account.id, password.value);
    password.value = '';
  });
}

function signInAgain(): void {
  void perform('credential', 'Microsoft 登录已更新', () => oauth.authorize({ purpose: 'mail', emailHint: account.email, accountId: account.id }));
}

function authorizeGraph(): void {
  void perform('graph', '以后通过 Microsoft Graph 发信', () => oauth.authorize({ purpose: 'graph-send', emailHint: account.email, accountId: account.id }));
}

function saveServers(): void {
  const nextServers = toServerPair(servers.value);
  if (!nextServers) {
    failure.value = { task: 'servers', info: { code: 'SERVER_ENDPOINT_REQUIRED', message: '请填写完整的 IMAP 与 SMTP 地址和端口', detail: null } };
    return;
  }
  void perform('servers', '服务器设置已更新', async () => {
    await accounts.update(account.id, { servers: nextServers });
  });
}

const useProxy = computed({
  get: () => account.useProxy,
  set: (isOn) => {
    void perform('proxy', null, async () => {
      await accounts.update(account.id, { useProxy: isOn });
    });
  },
});

async function removeAccount(): Promise<void> {
  const isConfirmed = await confirmations.ask({
    title: `移除 ${account.email}？`,
    description: '这台电脑上的邮件缓存、草稿和授权码会一并删除。服务器上的邮件不受影响，以后可以重新添加。',
    confirmLabel: '移除账户',
    isDanger: true,
  });
  if (isConfirmed) {
    await perform('remove', `已移除 ${account.email}`, () => accounts.remove(account.id));
  }
}
</script>

<template>
  <div class="editor">
    <SettingRow label="显示名称" description="收件人看到的发件人名字">
      <form class="inline-form" @submit.prevent="saveDisplayName">
        <BaseTextField v-model="displayName" label="显示名称" is-label-hidden maxlength="80" :placeholder="account.email" @blur="saveDisplayName" />
      </form>
    </SettingRow>

    <div class="block">
      <p class="block-label">签名</p>
      <SignatureEditor :signature-html="account.signatureHtml" :is-saving="runningTask === 'signature'" @save="saveSignature" />
      <SetupFailure v-if="getFailure('signature', 'name')" :failure="getFailure('signature', 'name')!" :is-proxy-configured="false" />
    </div>

    <template v-if="isOAuth">
      <SettingRow label="Microsoft 登录" description="登录失效或更换应用 ID 之后，在浏览器里重新授权">
        <BaseButton size="small" :is-loading="runningTask === 'credential'" @click="signInAgain">重新登录</BaseButton>
      </SettingRow>
      <SettingRow
        label="发信通道"
        :description="account.outgoingChannel === 'graph' ? '正通过 Microsoft Graph 发信' : '正通过 SMTP 发信；如果提示 SMTP 被停用，改用 Microsoft Graph'"
      >
        <BaseButton v-if="account.outgoingChannel === 'smtp'" size="small" :is-loading="runningTask === 'graph'" @click="authorizeGraph">改用 Graph</BaseButton>
      </SettingRow>
      <p v-if="oauth.isWaiting.value" class="waiting">请在浏览器里完成授权。<button type="button" @click="oauth.cancel()">取消</button></p>
    </template>
    <div v-else class="block">
      <p class="block-label">{{ credentialTitle }}</p>
      <form class="credential-form" @submit.prevent="saveCredential">
        <BaseTextField
          v-model="password"
          :label="credentialTitle"
          is-label-hidden
          type="password"
          autocomplete="new-password"
          maxlength="512"
          hint="保存前会先登录验证，填错不影响现在的连接"
        />
        <BaseButton class="save-credential" type="submit" :disabled="!password.trim()" :is-loading="runningTask === 'credential'">验证并保存</BaseButton>
      </form>
      <button v-if="consoleUrl" class="console-link" type="button" @click="openExternalLink(consoleUrl)">{{ provider.consoleLabel }}</button>
    </div>
    <SetupFailure v-if="getFailure('credential', 'graph')" :failure="getFailure('credential', 'graph')!" :is-proxy-configured="preferences.preferences.proxyUrl !== ''" />

    <SettingRow label="通过代理连接" :description="preferences.preferences.proxyUrl ? preferences.preferences.proxyUrl : '先到“网络”里填写代理地址'">
      <BaseSwitch v-model="useProxy" label="通过代理连接" :disabled="(!preferences.preferences.proxyUrl && !account.useProxy) || runningTask === 'proxy'" />
    </SettingRow>
    <SetupFailure v-if="getFailure('proxy')" :failure="getFailure('proxy')!" :is-proxy-configured="true" />

    <SettingRow label="服务器" :description="`${account.imap.host}:${account.imap.port} · ${account.smtp.host}:${account.smtp.port}`">
      <BaseButton size="small" variant="quiet" @click="isServerPanelOpen = !isServerPanelOpen">{{ isServerPanelOpen ? '收起' : '修改' }}</BaseButton>
    </SettingRow>
    <div v-if="isServerPanelOpen" class="server-panel">
      <ServerSettings v-model="servers">
        <SetupFailure v-if="getFailure('servers')" :failure="getFailure('servers')!" :is-proxy-configured="preferences.preferences.proxyUrl !== ''" />
        <BaseButton class="save-servers" size="small" :is-loading="runningTask === 'servers'" @click="saveServers">验证并保存</BaseButton>
      </ServerSettings>
    </div>

    <SettingRow label="移除账户" description="只删除这台电脑上的数据，服务器上的邮件不受影响">
      <BaseButton size="small" class="remove" icon="trash" :is-loading="runningTask === 'remove'" @click="removeAccount">移除</BaseButton>
    </SettingRow>
    <SetupFailure v-if="getFailure('remove')" :failure="getFailure('remove')!" :is-proxy-configured="false" />
  </div>
</template>

<style scoped>
.editor {
  padding: 2px 18px 6px;
  border-top: 1px solid var(--line-soft);
}

.inline-form {
  width: 260px;
}

.block {
  display: grid;
  gap: 9px;
  padding: 14px 0;
  border-top: 1px solid var(--line-soft);
}

.block + .setting-row {
  border-top: 1px solid var(--line-soft);
}

.block-label {
  font-weight: 560;
}

.credential-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
}

.save-credential {
  height: 36px;
}

.console-link,
.waiting button {
  justify-self: start;
  color: var(--accent);
  font-size: 13px;
  font-weight: 560;
}

.console-link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.waiting {
  padding-bottom: 12px;
  color: var(--text-secondary);
}

.server-panel {
  margin-bottom: 14px;
  padding: 14px 16px 16px;
  border-radius: var(--radius-medium);
  background: var(--surface-hover);
}

.save-servers {
  justify-self: start;
}

.remove {
  color: var(--danger);
}

.failure {
  margin: 0 0 14px;
}
</style>
